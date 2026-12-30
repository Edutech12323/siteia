(function(){
const me=document.currentScript,cor=me.dataset.cor||'#e05263',tema=me.dataset.tema||'geral';
function iniciar(){
const barra=document.createElement('div');
barra.style.cssText='position:fixed;left:0;top:0;height:5px;width:0;z-index:99999;pointer-events:none;background:'+cor;
document.body.append(barra);
addEventListener('scroll',()=>{const d=document.documentElement;barra.style.width=100*scrollY/(d.scrollHeight-innerHeight||1)+'%'});
if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
const svg=p=>'<svg viewBox="0 0 30 30" width="26" height="26" fill="currentColor">'+p+'</svg>';
const ICONES={
pet:[svg('<ellipse cx="15" cy="20" rx="8" ry="6"/><circle cx="5" cy="13" r="3"/><circle cx="11" cy="7" r="3"/><circle cx="19" cy="7" r="3"/><circle cx="25" cy="13" r="3"/>'),svg('<path d="M7 13h16v4H7z"/><circle cx="6" cy="12" r="4"/><circle cx="6" cy="18" r="4"/><circle cx="24" cy="12" r="4"/><circle cx="24" cy="18" r="4"/>')],
geral:[svg('<path d="M15 2l3.5 9.5L28 15l-9.5 3.5L15 28l-3.5-9.5L2 15l9.5-3.5z"/>'),svg('<circle cx="15" cy="15" r="7"/>')]};
const ic=ICONES[tema]||ICONES.geral,sorte=()=>ic[Math.random()*ic.length|0];
function fx(x,y,dx,dy,ms,op){
 const e=document.createElement('div');e.innerHTML=sorte();
 e.style.cssText='position:fixed;pointer-events:none;z-index:99998;left:'+x+'px;top:'+y+'px;color:'+cor;
 document.body.append(e);
 e.animate([{transform:'none',opacity:op},{transform:'translate('+dx+'px,'+dy+'px) rotate('+(Math.random()*360-180)+'deg)',opacity:0}],{duration:ms,easing:'ease-out'}).onfinish=()=>e.remove();
}
let lx=0,ly=0;
addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-lx,e.clientY-ly)>70){lx=e.clientX;ly=e.clientY;fx(lx+8,ly+8,0,-10,900,.6)}});
addEventListener('click',e=>{if(!e.clientX||!e.target.closest('button,a'))return;for(let i=0;i<10;i++){const a=i*.63;fx(e.clientX-13,e.clientY-13,Math.cos(a)*110,Math.sin(a)*110,900,.9)}},true);
setInterval(()=>{if(!document.hidden&&scrollY<innerHeight)fx(Math.random()*(innerWidth-30),-30,Math.random()*80-40,innerHeight*.8,5000,.45)},700);
const io=new IntersectionObserver(l=>l.forEach(v=>{if(v.isIntersecting){io.unobserve(v.target);v.target.animate([{opacity:0,translate:'0 50px'},{opacity:1,translate:'0 0'}],{duration:800,easing:'ease-out'})}}),{threshold:.2});
document.querySelectorAll('h1,h2,img').forEach(e=>io.observe(e));
document.querySelectorAll('[data-tilt],.card').forEach(n=>{
 n.addEventListener('pointermove',e=>{const r=n.getBoundingClientRect();n.style.transform='perspective(800px) rotateY('+((e.clientX-r.left)/r.width-.5)*10+'deg) rotateX('+(.5-(e.clientY-r.top)/r.height)*10+'deg)'});
 n.addEventListener('pointerleave',()=>n.style.transform='');
});
}
document.body?iniciar():addEventListener('DOMContentLoaded',iniciar);
})();

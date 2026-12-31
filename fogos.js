// Fogos da virada: 12 fogos (um por mês) toda vez que o app abre, de 31/12/2026 a 07/01/2027 (some sozinho depois).
// Não bloqueia toques, não sai em impressão nem nas imagens compartilhadas, respeita "reduzir movimento".
(function(){
  const INICIO=new Date(2026,11,31),FIM=new Date(2027,0,8),VOLTA=10*60000,QTD=12;
  const CORES=["#d9232e","#f5b301","#1f6feb","#12a150","#8b3fe0","#ff6a13"];
  const css=document.createElement("style");
  css.textContent=".fogos{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999}@media print{.fogos{display:none}}";
  document.head.appendChild(css);
  let ultima=0;
  function soltar(){
    const agora=new Date();
    if(agora<INICIO||agora>=FIM||document.hidden||document.querySelector(".fogos")||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    if(ultima&&Date.now()-ultima<VOLTA)return;
    ultima=Date.now();
    const c=document.createElement("canvas"),x=c.getContext("2d");if(!x)return;
    c.className="fogos";c.setAttribute("aria-hidden","true");c.setAttribute("data-html2canvas-ignore","true");
    const W=innerWidth,H=innerHeight,d=Math.min(devicePixelRatio||1,2),r=(a,b)=>a+Math.random()*(b-a);
    c.width=W*d;c.height=H*d;x.scale(d,d);document.body.appendChild(c);
    const n=W>800?70:44,forca=Math.min(W,H)*.42;
    const fogos=Array.from({length:QTD},(_,k)=>({t0:k*.5,x:W*r(.12,.88),y:H*r(.14,.5),cor:CORES[k%CORES.length],
      p:Array.from({length:n},(_,j)=>({a:j/n*Math.PI*2+r(-.05,.05),v:forca*r(.45,1),dourado:Math.random()<.2}))}));
    const SUBIDA=.7,VIDA=1.9,TOTAL=(QTD-1)*.5+SUBIDA+VIDA;let ini=null;
    const pos=(f,p,t)=>{const e=(1-Math.exp(-2.6*t))/2.6*1.6;return[f.x+Math.cos(p.a)*p.v*e,f.y+Math.sin(p.a)*p.v*e+H*.05*t*t];};
    function quadro(ms){
      if(ini===null)ini=ms;const T=(ms-ini)/1000;x.clearRect(0,0,W,H);x.lineCap="round";
      for(const f of fogos){
        let t=T-f.t0;if(t<0||t>SUBIDA+VIDA)continue;
        if(t<SUBIDA){const y=q=>H-(H-f.y)*(1-Math.pow(1-Math.max(0,q)/SUBIDA,2));
          x.globalAlpha=.9;x.strokeStyle="#f5b301";x.lineWidth=3;x.beginPath();x.moveTo(f.x,y(t-.08));x.lineTo(f.x,y(t));x.stroke();continue;}
        t-=SUBIDA;x.globalAlpha=Math.max(0,1-Math.pow(t/VIDA,2));x.lineWidth=W>800?3:2.4;
        for(const p of f.p){const a=pos(f,p,Math.max(0,t-.09)),b=pos(f,p,t);x.strokeStyle=p.dourado?"#f5b301":f.cor;x.beginPath();x.moveTo(a[0],a[1]);x.lineTo(b[0],b[1]);x.stroke();}
      }
      if(T<TOTAL)requestAnimationFrame(quadro);else c.remove();
    }
    requestAnimationFrame(quadro);
    setTimeout(()=>c.remove(),(TOTAL+4)*1000);
  }
  setTimeout(soltar,900);
  // app reaberto depois de ficar em segundo plano
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)setTimeout(soltar,600);});
})();

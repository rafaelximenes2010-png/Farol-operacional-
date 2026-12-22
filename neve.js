// Neve de Natal: uma nevada curta de tempos em tempos, de 1 a 25 de dezembro (some sozinha depois).
// Não bloqueia toques, não sai em impressão nem nas imagens compartilhadas, respeita "reduzir movimento".
(function(){
  const DURA=14000, PRIMEIRA=4000, INTERVALO=4*60000;
  const natal=()=>{const d=new Date();return d.getMonth()===11&&d.getDate()<=25;};
  const css=document.createElement("style");
  css.textContent=`.neve{position:fixed;inset:0;pointer-events:none;z-index:80;overflow:hidden}
.neve i{position:absolute;top:-30px;font-style:normal;line-height:1;color:#fff;text-shadow:0 0 2px #5b8fd6,0 0 5px rgba(60,110,190,.6);animation:neveCai linear both}
@keyframes neveCai{0%{transform:translate3d(0,0,0) rotate(0)}50%{transform:translate3d(var(--v),52vh,0) rotate(140deg)}100%{transform:translate3d(0,calc(100vh + 60px),0) rotate(280deg)}}
@media print{.neve{display:none}}`;
  document.head.appendChild(css);
  function nevar(){
    if(!natal()||document.hidden||document.querySelector(".neve")||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const w=document.createElement("div");w.className="neve";w.setAttribute("aria-hidden","true");w.setAttribute("data-html2canvas-ignore","true");
    const n=innerWidth>800?46:24,r=(a,b)=>a+Math.random()*(b-a);
    for(let k=0;k<n;k++){const f=document.createElement("i"),t=r(5.5,9);f.textContent="❄❅❆"[k%3]+"\uFE0E";
      f.style.cssText=`left:${r(0,98)}%;font-size:${r(10,22)}px;opacity:${r(.55,.95)};--v:${r(-40,40)}px;animation-duration:${t}s;animation-delay:${r(0,DURA/1000-t)}s`;w.appendChild(f);}
    document.body.appendChild(w);setTimeout(()=>w.remove(),DURA+300);
  }
  setTimeout(nevar,PRIMEIRA);setInterval(nevar,INTERVALO);
})();

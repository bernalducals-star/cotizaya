(function(root){
"use strict";
const KEY="cotizaya-offline-converters-v1";
const currencies=["UYU","CLP","MXN"];
const kinds=["blue","oficial","mep","eur","brl"];
const routes=["dolar-peso","euro-peso","real-peso-argentino","peso-uruguayo-peso-argentino","peso-chileno-peso-argentino","peso-mexicano-peso-argentino","bitcoin-peso-argentino"];
let downloading=false;
function read(){try{return JSON.parse(localStorage.getItem(KEY))||{}}catch(_){return {}}}
function write(obj){try{localStorage.setItem(KEY,JSON.stringify(obj));return true}catch(_){return false}}
function cacheValue(key,value){let s=read();if(!s.enabled)return;if(value===null)delete s[key];else if(value!==undefined)s[key]=value;write(s)}
const offline=()=>navigator.onLine===false;
const guard=()=>root.CotizaYaQuotes;
function refValid(q,code){
  const time=guard()?.sourceTime(q?.timestamp);
  if(!time||!guard().positive(q?.rate)||q.source!==(code==="MXN"?"DolarAPI + Frankfurter":"DolarAPI"))return false;
  if(code==="MXN"&&(!/^\d{4}-\d{2}-\d{2}$/.test(q.fxDate||"")||!Number.isFinite(Date.parse(q.fxDate))||q.fxDate>new Date().toISOString().slice(0,10)))return false;
  return typeof q.label==="string"&&q.label.length<350;
}
async function readQuotes(list){
  const g=guard();
  if(!offline()){
    const out=await g.readQuotes(list);
    if(!offline()){
      for(const k of list){
        const q=out[k];
        if(q?.venta&&g.sourceTime(q.fechaActualizacion)){
          const prev=read()["quote-"+k];
          if(!prev||Date.parse(q.fechaActualizacion)>=Date.parse(prev.fechaActualizacion))cacheValue("quote-"+k,q);
        }else if(k==="mep")cacheValue("quote-mep",null);
      }return out;
    }
  }
  const s=read(),out={};
  for(const k of list.filter(x=>x!=="mep"))out[k]=g.validate(s.enabled?s["quote-"+k]:null,k);
  if(list.includes("mep"))out.mep=g.validate(s.enabled?s["quote-mep"]:null,"mep",out.blue);
  return out;
}
async function readBitcoin(){
 const g=guard();
 if(!offline()){
   const q=await g.readBitcoin();
   if(!offline()){if(q?.ars&&g.sourceTime(q.fechaActualizacion)){const prev=read().btc;if(!prev||Date.parse(q.fechaActualizacion)>=Date.parse(prev.fechaActualizacion))cacheValue("btc",q)}return q}
 }
 const s=read(),q=s.enabled?s.btc:null;
 if(!q||!g.sourceTime(q.fechaActualizacion))return g.readBitcoin(async()=>null);
 return g.readBitcoin(async()=>({bitcoin:{usd:q.usd,ars:q.ars,usd_24h_change:q.usdChange,ars_24h_change:q.arsChange,last_updated_at:Math.floor(Date.parse(q.fechaActualizacion)/1000)}}));
}
async function readEuroUSD(){
 const g=guard();
 if(!offline()){
  const q=await g.readEuroUSD();
  if(!offline()){if(q)cacheValue("eurUSD",q);return q}
 }
 const s=read(),q=s.enabled?s.eurUSD:null;
 return g.readEuroUSD(async()=>q?[{base:"EUR",quote:"USD",rate:q.rate,date:q.date}]:[]);
}
async function readReference(code,fn){
 if(!offline()){
   try{const q=await fn(code);if(!offline()){const prior=read()["ref-"+code];if(refValid(q,code)&&(!prior||Date.parse(q.timestamp)>=Date.parse(prior.timestamp)))cacheValue("ref-"+code,q);return q}}catch(e){if(!offline())throw e}
 }
 const s=read(),q=s.enabled?s["ref-"+code]:null;
 if(!refValid(q,code))throw Error("Sin cotización válida guardada");
 return {...q,label:"Guardada · "+q.label};
}
function loadGuard(){
 if(guard())return Promise.resolve();
 return new Promise((resolve,reject)=>{const s=document.createElement("script");s.src="/js/quote-guard.js?v=2-conversores";s.onload=resolve;s.onerror=reject;document.head.append(s)});
}
function listAvailable(){
 const s=read();if(!guard())return 0;
 let count=0;const g=guard();
 for(const k of kinds)if(g.validate(s["quote-"+k],k).venta)count++;
 for(const c of currencies)if(refValid(s["ref-"+c],c))count++;
 if(g.positive(s.btc?.ars)&&g.sourceTime(s.btc?.fechaActualizacion))count++;
 return count;
}
async function askWorker(reg){
 const worker=reg.active;if(!worker)throw Error("Descarga todavía no activa");
 return new Promise((resolve,reject)=>{const p=new MessageChannel();const timer=setTimeout(()=>reject(Error("Tiempo de descarga agotado")),30000);
 p.port1.onmessage=e=>{clearTimeout(timer);e.data?.ok?resolve():reject(Error("Descarga incompleta"))};worker.postMessage({type:"PREPARE_CONVERTERS"},[p.port2])});
}
async function prepare(){
 if(offline()||downloading)return;
 downloading=true;render("Preparando descarga y consultando cotizaciones…");
 try{
  await loadGuard();
  const old=read();if(!write({...old,enabled:true}))throw Error("Almacenamiento no disponible");
  const reg=await navigator.serviceWorker.register("/sw-converters.js",{scope:"/"});
  await navigator.serviceWorker.ready;
  await askWorker(reg);
  const {getReferenceQuote}=await import("/js/cotizaciones-referencia.js?v=1");
  await Promise.allSettled([readQuotes(kinds),readBitcoin(),readEuroUSD(),...currencies.map(x=>readReference(x,getReferenceQuote))]);
  const saved=listAvailable();write({...read(),prepared:true});
  render(saved?"Listo: conversores guardados. "+saved+" referencias de 9 disponibles. Las restantes no calcularán sin datos.":"Conversores guardados; ninguna cotización válida disponible todavía. Reintentá con conexión.");
 }catch(e){render("No se completó la descarga. Reintentá con conexión; no se garantiza el acceso offline.")}
 finally{downloading=false;button.disabled=offline()}
}
let banner,button,status;
function render(message){
 if(!status)return;
 const s=read();
 status.textContent=message|| (offline()?(s.prepared?"SIN CONEXIÓN · Usás exclusivamente los valores guardados. Revisá fecha y fuente de cada cotización; no son precios actuales.":"SIN CONEXIÓN · No hay descarga confirmada. Solo se podrá calcular con un valor válido previamente guardado."):(s.prepared?"Conversores disponibles sin conexión. Volvé a descargar para actualizarlos.":"Guardá los siete conversores y las últimas cotizaciones válidas antes de quedarte sin internet."));
 button.disabled=offline()||downloading;
 button.textContent=s.prepared?"Actualizar conversores offline":"Guardar conversores sin conexión";
}
function init(){
 banner=document.createElement("section");banner.setAttribute("aria-label","Conversores sin conexión");
 banner.style.cssText="max-width:1040px;margin:12px auto;padding:12px;border:1px solid #8cae9e;border-radius:12px;background:var(--card-bg,#f2f5f2);color:var(--text,#123b2a);font:inherit;box-sizing:border-box;position:relative";
 status=document.createElement("p");status.style.cssText="margin:0 0 8px;font-size:.9rem";status.setAttribute("role","status");banner.append(status);
 button=document.createElement("button");button.type="button";button.style.cssText="padding:8px 12px;background:#086b50;color:#fff;border:0;border-radius:8px;cursor:pointer;font:inherit";banner.append(button);
 if(!("serviceWorker" in navigator)){button.hidden=true;render("Este navegador no permite descargar los conversores sin conexión.")}
 else{button.addEventListener("click",prepare);render()}
 const mount=document.getElementById("offline-converter-mount")||document.querySelector("header");
 if(mount)mount.insertAdjacentElement(document.getElementById("offline-converter-mount")?"afterbegin":"afterend",banner);else document.body.prepend(banner);
 window.addEventListener("online",()=>render());window.addEventListener("offline",()=>render());
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
root.CotizaYaOffline={readQuotes,readBitcoin,readEuroUSD,readReference};
})(globalThis);

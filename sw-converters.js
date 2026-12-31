"use strict";
const VERSION="cotizaya-converters-v1";
const paths=["dolar-peso","euro-peso","real-peso-argentino","peso-uruguayo-peso-argentino","peso-chileno-peso-argentino","peso-mexicano-peso-argentino","bitcoin-peso-argentino"].map(x=>"/conversor-"+x);
const assets=["/conversores-offline.html","/cotizaya-design.css?v=1","/cotizaya-design.css?v=2","/cotizaya-theme.js?v=1","/js/copyright-year.js","/js/quote-guard.js?v=1","/js/quote-guard.js?v=2-conversores","/js/cotizaciones-referencia.js?v=1","/js/offline-converters.js","/site.webmanifest","/android-chrome-192x192.png","/favicon.ico"];
const all=[...paths,...assets];
async function prepare(){
 const cache=await caches.open(VERSION);
 // Download exact same-origin resources. The root market dashboard and every API remain uncached.
 const responses=await Promise.all(all.map(async p=>{const r=await fetch(p,{cache:"reload"});if(!r.ok||new URL(r.url).origin!==location.origin)throw Error("Offline resource unavailable");return [p,r]}));
 await Promise.all(responses.map(([p,r])=>cache.put(p,r)));
}
self.addEventListener("install",e=>e.waitUntil(self.skipWaiting()));
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("message",e=>{if(e.data?.type==="PREPARE_CONVERTERS")e.waitUntil(prepare().then(()=>e.ports[0]?.postMessage({ok:true}),()=>e.ports[0]?.postMessage({ok:false})))});
self.addEventListener("fetch",e=>{
 const u=new URL(e.request.url);if(u.origin!==location.origin||e.request.method!=="GET")return;
 const nav=e.request.mode==="navigate";
 const path=u.pathname.replace(/\.html$/,"").replace(/\/$/,"")||"/";
 const key=nav?(paths.includes(path)?path:path==="/"?"/conversores-offline.html":null):all.includes(u.pathname+u.search)?u.pathname+u.search:null;
 if(!key)return;
 e.respondWith(fetch(e.request).catch(async()=>{const hit=await (await caches.open(VERSION)).match(key);if(hit)return hit;return new Response("Sin conexión: los conversores aún no fueron descargados.",{status:503,headers:{"Content-Type":"text/plain;charset=utf-8"}})}));
});

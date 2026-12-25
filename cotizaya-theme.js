/* Compatibilidad de tema: misma preferencia que la portada existente. */
(function(){
  'use strict';
  var key='cotizaya_theme_v1', root=document.documentElement;
  function read(){try{return localStorage.getItem(key)}catch(e){return null}}
  function write(mode){try{localStorage.setItem(key,mode)}catch(e){}}
  function initial(){var v=read();return v==='light'||v==='dark'?v:window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}
  function apply(mode){
    var dark=mode==='dark';
    root.setAttribute('data-theme',dark?'dark':'light');
    if(document.body)document.body.classList.toggle('dark',dark);
    var button=document.getElementById('theme-toggle'), icon=document.getElementById('theme-icon');
    if(button){button.setAttribute('aria-label',dark?'Cambiar a modo claro':'Cambiar a modo oscuro');button.setAttribute('aria-pressed',String(dark));}
    if(icon)icon.innerHTML=dark?'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/></svg>':'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/></svg>';
  }
  apply(initial());
  function ready(){apply(initial());var button=document.getElementById('theme-toggle');if(button)button.addEventListener('click',function(){var next=root.getAttribute('data-theme')==='dark'?'light':'dark';write(next);apply(next)})}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
  window.addEventListener('storage',function(e){if(e.key===key)apply(initial())});
})();

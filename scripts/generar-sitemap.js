import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sitemap = path.join(root, "sitemap.xml");
const history = path.join(root, "historico");
const base = "https://cotizaya.ar";
const daily = /^https:\/\/cotizaya\.ar\/historico\/(\d{4}-\d{2}-\d{2})\/$/;
function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch(e) { if(e.code === "ENOENT") return false; throw e; }
}
const published = fs.readdirSync(history, {withFileTypes:true})
  .filter(d => d.isDirectory() && validDate(d.name) && isFile(path.join(history,d.name,"index.html")))
  .map(d => d.name).sort();
if (!published.length) throw Error("No se detectaron fichas publicadas; no se modificó el sitemap.");
const known = new Set(published);
const old = fs.readFileSync(sitemap,"utf8");
const blocks = [...old.matchAll(/  <url>\n[\s\S]*?\n  <\/url>\n/g)];
const header = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
const footer = '</urlset>\n';
const body=old.slice(header.length,-footer.length);
const remainder=body.replace(/  <url>\n[\s\S]*?\n  <\/url>\n/g,"").replace(/<!--[^]*?-->/g,"").trim();
if(!blocks.length || !old.startsWith(header) || !old.endsWith(footer) || remainder) throw Error("Formato de sitemap inesperado; no se modificó.");
const seen = new Set(), kept=[], removed=[];
for(const [block] of blocks){
  const matches=[...block.matchAll(/<loc>([^<]+)<\/loc>/g)];
  if(matches.length!==1)throw Error("Entrada inválida; no se modificó el sitemap.");
  const loc=matches[0][1];
  if(seen.has(loc))throw Error("Entrada duplicada; no se modificó el sitemap.");
  seen.add(loc);
  const match=daily.exec(loc);
  if(match && !known.has(match[1])){removed.push(block);continue;}
  if(loc===base+"/historico/"&&!isFile(path.join(history,"index.html"))){removed.push(block);continue;}
  kept.push(block);
}
const added=[];
function append(loc,changefreq,priority){
  if(seen.has(loc))return;
  seen.add(loc);
  added.push('  <url>\n    <loc>'+loc+'</loc>\n    <changefreq>'+changefreq+'</changefreq>\n    <priority>'+priority+'</priority>\n  </url>\n');
}
if(isFile(path.join(history,"index.html")))append(base+"/historico/","daily","0.7");
for(const date of published.slice().reverse())append(base+"/historico/"+date+"/","never","0.5");
let xml=old;
for(const block of removed)xml=xml.replace(block,"");
xml=xml.slice(0,-footer.length)+added.join("")+footer;
fs.writeFileSync(sitemap,xml,"utf8");
fs.writeFileSync(path.join(history,"fechas-publicadas.json"),JSON.stringify(published)+"\n","utf8");
console.log("Sitemap: "+(kept.length+added.length)+" URLs. Fichas históricas comprobadas: "+published.length);

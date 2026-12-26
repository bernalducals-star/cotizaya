import fetch from "node-fetch";
import RSSParser from "rss-parser";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

const parser = new RSSParser();

// Solo fuentes en español.
// Se quitó "Ámbito Dólar" (https://www.ambito.com/rss/dolar.xml): devuelve HTTP 404.
// Las notas de dólar ya entran por los feeds de Ámbito Economía y Ámbito Finanzas.
const FEEDS = [
  { url: "https://www.ambito.com/rss/economia.xml", source: "Ámbito", category: "economia" },
  { url: "https://www.ambito.com/rss/finanzas.xml", source: "Ámbito Finanzas", category: "economia" },
  { url: "https://www.infobae.com/arc/outboundfeeds/rss/?outputType=xml", source: "Infobae", category: "economia" },
  { url: "https://www.cronista.com/rss/economia/", source: "El Cronista", category: "economia" },
  { url: "https://www.iprofesional.com/rss/economia", source: "iProfesional", category: "economia" },
  { url: "https://www.iprofesional.com/rss/finanzas", source: "iProfesional Finanzas", category: "economia" },
  { url: "https://criptotendencia.com/feed/", source: "CriptoTendencia", category: "cripto" },
  { url: "https://www.criptonoticias.com/feed/", source: "CriptoNoticias", category: "cripto" },
];

const MAX_ITEMS = 100;          // antes 50: más margen para que las notas viejas no desaparezcan enseguida
const ITEMS_PER_FEED = 10;
const CRIPTO_MAX_PER_FEED = 5;  // evita que cripto ocupe la mitad de la lista

function slugify(text) {
  return text
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

// Fecha en hora de Argentina (antes se usaba UTC y las notas de la noche quedaban con el día siguiente)
function todayAR() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
}

function toDate(dateStr) {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  } catch {
    return "";
  }
}

// Escapa los "&" sueltos que rompen el parser XML (caso El Cronista)
function sanitizeXml(xml) {
  return xml.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
}

// Los extractos son opcionales: ante código o contenido dudoso, mostrar el titular y su fuente.
const CODE = /(?:<script\b|<iframe\b|\bjavascript:|GoogleAnalyticsObject|GoogleTagManager|\bgtag\s*\(|\bdataLayer\b|\bfunction\s*\(|\bfbq\s*\(|\bdocument\.|\bwindow\.|\(i\[r\]|\bvar\s+\w+\s*=|\bconst\s+\w+\s*=)/i;
function plainText(text) {
  return String(text || "").replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi, entity => {
    const key = entity.slice(1,-1).toLowerCase();
    const named = {amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "};
    if (key in named) return named[key];
    const n = key.startsWith("#x") ? parseInt(key.slice(2),16) : Number(key.slice(1));
    return Number.isInteger(n) && n>=32 && n<=0x10ffff && !(n>=0xd800 && n<=0xdfff) ? String.fromCodePoint(n) : " ";
  });
}
function toSummary(text) {
  if (!text || CODE.test(String(text)) || CODE.test(plainText(text))) return "";
  let clean = plainText(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\s*La nota .*? se publicó primero en .*$/i, "")
    .replace(/\s*The post .*? appeared first on .*$/i, "").trim();
  if (CODE.test(clean) || /[<>]/.test(clean)) return "";
  if (clean.length <= 160) return clean;
  const short = clean.slice(0,160).replace(/\s+\S*$/, "");
  return short ? short + "…" : "";
}
function validLink(link) {
  try { const u = new URL(link); return u.protocol === "https:" && !u.username && !u.password; }
  catch { return false; }
}

function inferTags(title, category) {
  const base = category === "cripto"
    ? ["cripto", "bitcoin"]
    : ["economía", "argentina"];

  const keywords = ["dólar", "inflación", "bitcoin", "ethereum", "reservas", "brecha", "bonos", "riesgo país", "cepo", "tipo de cambio", "peso", "milei", "bcra", "deuda"];
  const found = keywords.filter(k =>
    title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(
      k.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    )
  );

  return [...new Set([...base, ...found])].slice(0, 4);
}

// Detectar si el texto está en inglés
function isEnglish(text) {
  if (!text) return false;
  const englishWords = ["the", "and", "for", "with", "that", "this", "from", "are", "has", "was", "will", "have", "been", "its", "not", "but", "they", "new", "says", "still", "below", "risks", "could", "would", "market", "bitcoin", "crypto"];
  const words = text.toLowerCase().split(/\s+/);
  const englishCount = words.filter(w => englishWords.includes(w)).length;
  return englishCount >= 3; // Si tiene 3+ palabras inglesas comunes, es inglés
}

function isRelevant(title, category, source = "", link = "") {
  if (!title || isEnglish(title) || CODE.test(title)) return false;
  const t = title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // No basta que el título diga Argentina o que el feed se llame economía/cripto.
  const offTopic = /\b(casinos?|apuestas? deportivas?|futbol|basket|tenis|formula 1|peliculas?|series? de television|incendios?|inundaciones?|evacuad[oa]s?|nacimientos de barro|seguridad alimentaria|personaje de la semana|feliz navidad|vuelos para las fiestas)\b/;
  if (offTopic.test(t)) return false;
  const crypto = /\b(bitcoin|btc|ethereum|eth|usdt|usdc|criptomonedas?|criptoactivos?|criptos?|cripto|stablecoins?|wallets?|autocustodia|blockchain|tokeniz\w*|hashrate|tether|coinbase)\b/;
  if (category === "cripto") return crypto.test(t);
  const finance = /\b(dolar(?:es)?|euros?|inflacion|economi\w*|finanz\w*|financier\w*|banc\w*|pesos?|mercados?|bolsa|reservas|bcra|deuda|bonos|acciones|fmi|cepo|export\w*|import\w*|salarios?|sueldos?|jubilaci\w*|impuestos?|ganancias|iva|tipo de cambio|brecha|plazo fijo|inversi\w*|ahorros?|credit\w*|tasas?|paritaria\w*|arca|rigi|riesgo pais|aguinaldo|pymes|tarjetas? de credito|actividad economica|industria|consumo|soja|divisas|corrida|capitales|retenciones|devaluaci\w*|precio\w*)\b/;
  if (source === "Infobae") {
    // Su RSS es general e internacional, no un feed de economía argentina.
    try { if (!/^\/economia(?:\/|$)/.test(new URL(link).pathname)) return false; }
    catch { return false; }
  }
  return finance.test(t) || crypto.test(t);
}

function cleanItem(item) {
  if (!item || typeof item !== "object" || !validLink(item.link)) return null;
  const title = plainText(item.title).replace(/\s+/g," ").trim();
  if (!title || /[<>]/.test(title) || !/^[a-z0-9-]+$/.test(item.slug || "") ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.date || "") || item.date > todayAR() ||
      !["economia","cripto"].includes(item.category) ||
      !isRelevant(title,item.category,item.source,item.link)) return null;
  return {...item,title,summary:toSummary(item.summary)};
}

async function fetchFeed(feed) {
  try {
    const response = await fetch(feed.url, {
      headers: { "User-Agent": "CotizaYa-Bot/1.0" },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = sanitizeXml(await response.text());
    const parsed = await parser.parseString(xml);

    const items = (parsed.items || []).slice(0, ITEMS_PER_FEED).map(item => {
      const title = plainText(item.title).trim();
      const slug = slugify(title);
      const category = feed.category;

      return {
        title,
        slug,
        category,
        date: toDate(item.pubDate || item.isoDate),
        summary: toSummary(item.contentSnippet || item.content || item.summary || ""),
        link: item.link || "",
        source: feed.source,
        tags: inferTags(title, category),
        featured: false,
        related: [],
      };
    }).map(cleanItem).filter(Boolean);

    return feed.category === "cripto" ? items.slice(0, CRIPTO_MAX_PER_FEED) : items;

  } catch (e) {
    console.warn(`⚠️  Feed falló: ${feed.source} — ${e.message}`);
    return [];
  }
}

async function main() {
  console.log("CotizaYa: generando noticias.json…");

  const results = process.argv.includes("--clean-only") ? [] : await Promise.allSettled(FEEDS.map(fetchFeed));

  const all = results
    .filter(r => r.status === "fulfilled")
    .flatMap(r => r.value);

  const seen = new Set();
  const deduped = all.filter(it => {
    if (seen.has(it.slug)) return false;
    seen.add(it.slug);
    return true;
  });

  const fresh = deduped.sort((a, b) => new Date(b.date) - new Date(a.date));

  const outDir = path.resolve("noticias");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "noticias.json");

  // Leer noticias existentes para mergear
  let existing = [];
  if (fs.existsSync(outPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(outPath, "utf-8"));
      if (!Array.isArray(existing)) existing = [];
    } catch {
      existing = [];
    }
  }

  const validExisting = existing.map(cleanItem).filter(Boolean);
  if (!fresh.length && !validExisting.length) {
    console.log("Sin noticias verificables; no se reemplaza el archivo existente.");
    return;
  }
  const existingSlugs = new Set(validExisting.map(n => n.slug));
  const freshSlugs = new Set(fresh.map(n => n.slug));
  const merged = [...fresh,...validExisting.filter(n => !freshSlugs.has(n.slug))]
    .filter((n,i,a) => a.findIndex(x => x.slug === n.slug) === i)
    .sort((a,b) => b.date.localeCompare(a.date))
    .slice(0,MAX_ITEMS);
  fs.writeFileSync(outPath,JSON.stringify(merged,null,2),"utf-8");
  console.log(`${merged.length} titulares válidos; ${existing.length-validExisting.length} retirados del listado; ${fresh.filter(n=>!existingSlugs.has(n.slug)).length} nuevos.`);
}

export { cleanItem, isRelevant, toSummary, validLink };
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(e => { console.error("Error fatal:",e); process.exit(1); });
}

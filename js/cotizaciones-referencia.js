/* CotizaYa: tasas compartidas entre portada y conversores.
 * UYU y CLP: venta del dato oficial publicado por DolarAPI.
 * MXN: paridad orientativa USD/ARS venta ÷ USD/MXN Frankfurter.
 * No hay cotizaciones ficticias, divisores constantes ni extrapolación silenciosa.
 */
const DOLARAPI = "https://dolarapi.com/v1";
const FX_MXN = "https://api.frankfurter.dev/v2/rates?base=USD&quotes=MXN";
const TZ = "America/Argentina/Buenos_Aires";
export function positive(value) {
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) value = Number(value);
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}
export function parseSourceTime(value) {
  if (typeof value !== "string" || !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) && d.getTime() <= Date.now() + 5 * 60 * 1000 ? d : null;
}
function isoDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T12:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value &&
    d.getTime() <= Date.now() + 24 * 60 * 60 * 1000;
}
function formatTime(d) { return d.toLocaleString("es-AR", { timeZone:TZ }); }
function formatDay(s) { return s.split("-").reverse().join("/"); }
export async function readPublicJSON(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { cache: "no-store", signal:controller.signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.json();
  } finally { clearTimeout(timeout); }
}
export async function getReferenceQuote(currency, options = {}) {
  const fetchJSON = options.fetchJSON || readPublicJSON;
  const code = String(currency).toUpperCase();
  if (code === "UYU" || code === "CLP") {
    const row = await fetchJSON(DOLARAPI + "/cotizaciones/" + code.toLowerCase());
    const rate = positive(row?.venta), time = parseSourceTime(row?.fechaActualizacion);
    if (row?.moneda !== code || rate === null || !time) throw new Error("Dato o fecha de referencia inválidos");
    return { rate, source: "DolarAPI", label: "Venta · DolarAPI · dato del " + formatTime(time), timestamp: time.toISOString() };
  }
  if (code !== "MXN") throw new Error("Moneda no soportada");
  const [official, fx] = await Promise.all([
    Object.prototype.hasOwnProperty.call(options,"official") ? options.official : fetchJSON(DOLARAPI + "/dolares/oficial"),
    fetchJSON(FX_MXN)
  ]);
  const row = Array.isArray(fx) ? fx.find(x => x.base === "USD" && x.quote === "MXN") : null;
  const usd = positive(official?.venta), mxn = positive(row?.rate);
  const time = parseSourceTime(official?.fechaActualizacion);
  if (official?.moneda !== "USD" || usd === null || mxn === null || !time || !isoDay(row?.date)) throw new Error("No hay cruce válido USD/ARS y USD/MXN");
  const rate = positive(usd / mxn);
  if (rate === null) throw new Error("Cruce inválido");
  return { rate, source:"DolarAPI + Frankfurter", label:"Estimación · USD/ARS " + formatTime(time) + " · USD/MXN " + formatDay(row.date), timestamp:time.toISOString(), fxDate:row.date };
}

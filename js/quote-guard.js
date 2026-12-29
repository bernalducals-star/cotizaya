/* CotizaYa — validación de cotizaciones de DolarAPI.
 * Un valor inválido/nulo nunca se convierte a 0, 1 o a otra moneda.
 * El filtro de 5% del MEP es una medida preventiva, no una tasación independiente.
 * Una diferencia con el blue mayor a 8% se informa sin asumir que es un error.
 */
(function (root) {
  "use strict";
  const tz = "America/Argentina/Buenos_Aires";
  const base = "https://dolarapi.com/v1";
  const endpoint = {
    blue: "/dolares/blue", oficial: "/dolares/oficial", mep: "/dolares/bolsa",
    ccl: "/dolares/contadoconliqui", tarjeta: "/dolares/tarjeta",
    mayorista: "/dolares/mayorista", eur: "/cotizaciones/eur", brl: "/cotizaciones/brl"
  };
  const casa = { blue:"blue", oficial:"oficial", mep:"bolsa", ccl:"contadoconliqui", tarjeta:"tarjeta", mayorista:"mayorista" };
  function positive(value) {
    if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) value = Number(value);
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  }
  function sourceTime(value) {
    if (typeof value !== "string") return null;
    const m=value.match(/^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i);
    if (!m) return null;
    const yr=Number(m[1]), mo=Number(m[2]), day=Number(m[3]);
    if (yr < 1900 || mo < 1 || mo > 12 || day < 1 || day > new Date(Date.UTC(yr,mo,0)).getUTCDate()) return null;
    const t=Date.parse(value);
    return Number.isFinite(t) && t <= Date.now() + 5*60*1000 ? new Date(t) : null;
  }
  function unavailable(kind, reason) {
    return {compra:null, venta:null, fechaActualizacion:null,
      status:kind==="mep"?"Dato en revisión":"Cotización no disponible", reason, warning:""};
  }
  function validate(data, kind, blue) {
    if (!data || typeof data !== "object") return unavailable(kind, "No se recibió un dato utilizable de la fuente.");
    const buy=positive(data.compra), sell=positive(data.venta), time=sourceTime(data.fechaActualizacion);
    const expectedCurrency=kind==="eur"?"EUR":kind==="brl"?"BRL":"USD";
    if ((data.moneda != null && data.moneda !== expectedCurrency) ||
      (casa[kind] && data.casa != null && data.casa !== casa[kind])) return unavailable(kind,"La fuente devolvió otra cotización.");
    if (buy===null || sell===null || sell < buy || !time) return unavailable(kind,"Precio o fecha de origen inválidos.");
    if (kind==="mep" && (sell-buy)/buy > .05 + 1e-10) return unavailable(kind,"La diferencia entre compra y venta supera el 5%; se omitió este dato.");
    const warning = kind==="mep" && positive(blue?.venta) !== null &&
      Math.abs(sell-blue.venta)/blue.venta > .08 + 1e-10
      ? "La diferencia con el blue supera el 8%; son mercados distintos. Contrastá antes de operar."
      : "";
    return {compra:buy, venta:sell, fechaActualizacion:time.toISOString(), status:"", reason:"", warning};
  }
  function dateLabel(row, hour=true) {
    const d=sourceTime(row?.fechaActualizacion);
    if (!d) return "";
    const options={timeZone:tz, day:"2-digit",month:"2-digit",year:"numeric"};
    if (hour) Object.assign(options,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    return d.toLocaleString("es-AR",options);
  }
  function note(row, hour=true) {
    if (!row?.venta) return row?.status || "Cotización no disponible";
    const date=dateLabel(row,hour);
    return "DolarAPI · dato del "+date+(row.warning?" · "+row.warning:"");
  }
  async function readJSON(url) {
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),9000);
    try {
      const response=await fetch(url,{signal:controller.signal,cache:"no-store"});
      if (!response.ok) throw new Error("HTTP "+response.status);
      return await response.json();
    } finally { clearTimeout(timeout); }
  }
  async function readQuotes(kinds, read=readJSON) {
    const raw=await Promise.all(kinds.map(async kind=>{
      try { return await read(base+endpoint[kind]); } catch (_) { return null; }
    }));
    const out={};
    kinds.forEach((kind,i)=>{ if(kind!=="mep") out[kind]=validate(raw[i],kind); });
    if(kinds.includes("mep")) out.mep=validate(raw[kinds.indexOf("mep")],"mep",out.blue);
    return out;
  }
  // CoinGecko /simple/price returns prices in the requested currencies and
  // last_updated_at in Unix seconds (not the time our page made the request).
  const btcURL="https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,ars&include_last_updated_at=true&include_24hr_change=true";
  async function readBitcoin(read=readJSON) {
    const empty={usd:null,ars:null,usdChange:null,arsChange:null,fechaActualizacion:null};
    try {
      const row=(await read(btcURL))?.bitcoin;
      const unix=row?.last_updated_at;
      if (!Number.isSafeInteger(unix) || unix<1230940800 || unix*1000>Date.now()+5*60*1000) return empty;
      const fecha=new Date(unix*1000).toISOString();
      if (!sourceTime(fecha)) return empty;
      const usd=positive(row?.usd), ars=positive(row?.ars);
      const numeric=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
      if (!usd&&!ars) return empty;
      return {usd, ars, usdChange:usd?numeric(row?.usd_24h_change):null,
        arsChange:ars?numeric(row?.ars_24h_change):null, fechaActualizacion:fecha};
    } catch (_) { return empty; }
  }
  // Frankfurter publishes dated EUR/USD reference rates. No fixed conversion
  // constants; if either leg is missing the separate blue estimate is omitted.
  const euroUSDURL="https://api.frankfurter.dev/v2/rates?base=EUR&quotes=USD";
  function validDay(day) {
    if (typeof day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const d=new Date(day+"T00:00:00Z");
    return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day&&day<=new Date().toISOString().slice(0,10);
  }
  async function readEuroUSD(read=readJSON) {
    try {
      const rows=await read(euroUSDURL);
      const matches=Array.isArray(rows)?rows.filter(x=>x?.base==="EUR"&&x?.quote==="USD"):[];
      if (matches.length!==1) return null;
      const row=matches[0], rate=positive(row.rate);
      return rate&&validDay(row.date)?{rate,date:row.date}:null;
    } catch (_) { return null; }
  }
  function euroBlueEstimate(blue, fx) {
    const rate=positive(blue?.venta), cross=positive(fx?.rate);
    if (!rate || !sourceTime(blue?.fechaActualizacion) || !cross || !validDay(fx?.date)) return null;
    const result=positive(rate*cross);
    return result?{rate:result, blueDate:blue.fechaActualizacion, fxDate:fx.date}:null;
  }
  root.CotizaYaQuotes=Object.freeze({validate,unavailable,positive,sourceTime,dateLabel,note,readQuotes,readBitcoin,readEuroUSD,euroBlueEstimate});
})(globalThis);

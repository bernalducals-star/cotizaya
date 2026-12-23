"""Añade cierres diarios de Bluelytics sin modificar registros existentes."""
import argparse
import json
import math
import os
import tempfile
from datetime import date, datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

URL = "https://api.bluelytics.com.ar/v2/evolution.json"
SOURCES = {"Blue", "Oficial"}
DEFAULT_PATH = Path("datos/historial.json")

def parse_records(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError("El historial no es una lista válida")
    result = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Formato de registro inválido")
        if row.get("source") not in SOURCES:
            continue
        day = date.fromisoformat(row["date"])
        for field in ("value_buy", "value_sell"):
            value = row[field]
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value <= 0:
                raise ValueError(f"Cotización inválida: {day} {row['source']}")
        key = (row["date"], row["source"])
        if key in result:
            raise ValueError(f"Registro duplicado: {key}")
        result[key] = row
    if not result:
        raise ValueError("Sin registros de Blue y Oficial")
    return result

def merge(existing, incoming, today):
    old = parse_records(existing)
    remote = parse_records(incoming)
    overlap = old.keys() & remote.keys()
    if len(overlap) < 20:
        raise ValueError("Solapamiento insuficiente: no se reconoce la fuente original")
    # Validación estricta de los 20 registros comunes más recientes.
    for k in sorted(overlap, reverse=True)[:20]:
        if any(old[k][f] != remote[k][f] for f in ("value_buy", "value_sell")):
            raise ValueError(f"La fuente cambió un cierre ya guardado: {k}; revisar manualmente")
    newest = max(d for d, _ in old)
    # Solo días ya terminados en Argentina. Si falta una contraparte, no añadir ese día.
    days = {d for d, _ in remote if newest < d < today.isoformat()}
    additions = []
    for day in sorted(days, reverse=True):
        if not all((day, source) in remote for source in SOURCES):
            raise ValueError(f"Falta un cierre Blue u Oficial del {day}")
        for source in ("Oficial", "Blue"):
            row = remote[(day, source)]
            additions.append({f: row[f] for f in ("date", "source", "value_sell", "value_buy")})
    return additions + existing, len(additions)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--historial", type=Path, default=DEFAULT_PATH)
    ap.add_argument("--fuente-local", type=Path, help="JSON descargado para pruebas")
    ap.add_argument("--simular", action="store_true", help="Validar sin escribir")
    args = ap.parse_args()
    existing = json.loads(args.historial.read_text(encoding="utf-8"))
    if args.fuente_local:
        incoming = json.loads(args.fuente_local.read_text(encoding="utf-8"))
    else:
        req = Request(URL, headers={"User-Agent":"CotizaYa-Historical-Update/1.0", "Accept":"application/json"})
        with urlopen(req, timeout=30) as response:
            incoming = json.load(response)
    today = datetime.now(ZoneInfo("America/Argentina/Buenos_Aires")).date()
    merged, count = merge(existing, incoming, today)
    print(f"{count} registros nuevos. Total: {len(merged)}. Último cierre: {max(i['date'] for i in merged)}.")
    if count and not args.simular:
        # Escribir atómicamente solo después de validar todo. Nunca sobrescribir cierres.
        tmp = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.historial.parent, delete=False) as f:
                tmp = Path(f.name)
                json.dump(merged, f, ensure_ascii=False, indent=2)
                f.write("\n")
            os.replace(tmp, args.historial)
        finally:
            if tmp and tmp.exists():
                tmp.unlink()

if __name__ == "__main__":
    main()

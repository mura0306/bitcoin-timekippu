#!/usr/bin/env python3
"""価格スナップショット（data/*.json）を作り直すスクリプト。標準ライブラリのみ。
使い方: python3 scripts/build_data.py
- BTC/USD 日次終値: https://github.com/rcaljouw/btc-price-history (Bitstampの公開APIから毎日自動更新)
- Fear & Greed Index: https://alternative.me/crypto/fear-and-greed-index/ （2018-02〜）
- USD/JPY・USD/KRW 日次レート: https://github.com/datasets/exchange-rates (FRB H.10 由来)
"""
import csv, io, json, datetime as dt, urllib.request, pathlib

BTC_URL = "https://raw.githubusercontent.com/rcaljouw/btc-price-history/main/data/btc-usd-daily.csv"
FX_URL = "https://raw.githubusercontent.com/datasets/exchange-rates/main/data/daily.csv"
FNG_URL = "https://api.alternative.me/fng/?limit=0&format=json"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data"

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "bitcoin-timekippu-data-bot"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode()

def main():
    rows = list(csv.DictReader(io.StringIO(get(BTC_URL))))
    start = dt.date.fromisoformat(rows[0]["date"])
    closes, prev = [], start - dt.timedelta(days=1)
    for r in rows:
        d = dt.date.fromisoformat(r["date"])
        while (d - prev).days > 1:          # 欠損日は前日終値で埋める
            closes.append(closes[-1]); prev += dt.timedelta(days=1)
        closes.append(round(float(r["close"]), 2)); prev = d
    OUT.mkdir(exist_ok=True)
    (OUT / "btc-usd-daily.json").write_text(json.dumps({
        "source": "Bitstamp（rcaljouw/btc-price-history 経由）",
        "sourceUrl": "https://github.com/rcaljouw/btc-price-history",
        "start": start.isoformat(), "end": prev.isoformat(),
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "close": closes}, separators=(",", ":")))

    fx = {"JPY": {}, "KRW": {}}
    names = {"Japan": "JPY", "South Korea": "KRW"}
    for r in csv.DictReader(io.StringIO(get(FX_URL))):
        c = names.get(r["Country"])
        if c and r["Exchange rate"] not in ("", "."):
            fx[c][r["Date"]] = float(r["Exchange rate"])
    last_fx = min(max(v) for v in fx.values())
    out = {"source": "FRB H.10（datasets/exchange-rates 経由）",
           "sourceUrl": "https://github.com/datasets/exchange-rates",
           "start": start.isoformat(), "end": last_fx}
    for c, table in fx.items():
        d, end, rate, rates = start, dt.date.fromisoformat(last_fx), None, []
        while d <= end:                     # 土日祝は直前の営業日レートで埋める
            rate = table.get(d.isoformat(), rate); rates.append(rate); d += dt.timedelta(days=1)
        out[c] = rates
    (OUT / "usd-fx-daily.json").write_text(json.dumps(out, separators=(",", ":")))
    # Fear & Greed Index（alternative.me）。取得できなければ既存ファイルを残す
    try:
        rows = json.loads(get(FNG_URL))["data"]
        vals = {dt.datetime.fromtimestamp(int(r["timestamp"]), dt.timezone.utc).date(): int(r["value"]) for r in rows}
        d0, d1 = min(vals), max(vals)
        arr, d = [], d0
        while d <= d1:
            arr.append(vals.get(d)); d += dt.timedelta(days=1)
        (OUT / "fng-daily.json").write_text(json.dumps({
            "source": "Alternative.me Crypto Fear & Greed Index",
            "sourceUrl": "https://alternative.me/crypto/fear-and-greed-index/",
            "start": d0.isoformat(), "end": d1.isoformat(), "value": arr}, separators=(",", ":")))
        print("FNG", d0, "→", d1)
    except Exception as e:
        print("FNG skipped:", e)
    print("BTC", start, "→", prev, len(closes), "days / FX →", last_fx)

if __name__ == "__main__":
    main()

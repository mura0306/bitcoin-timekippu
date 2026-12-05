#!/usr/bin/env python3
"""価格スナップショット（data/*.json）を作り直すスクリプト。標準ライブラリのみ。
使い方: python3 scripts/build_data.py
- BTC/USD 日次終値: Bitstamp 公開API（https://www.bitstamp.net/api/ 、APIキー不要）から直接取得
- Fear & Greed Index: https://alternative.me/crypto/fear-and-greed-index/ （2018-02〜）
- USD/JPY・USD/KRW 日次レート: https://github.com/datasets/exchange-rates (FRB H.10 由来)
"""
import csv, io, json, sys, time, datetime as dt, urllib.request, pathlib

BITSTAMP = "https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000&start={start}"
BTC_START = dt.date(2011, 8, 18)   # Bitstamp の日足が始まる日
FX_URL = "https://raw.githubusercontent.com/datasets/exchange-rates/main/data/daily.csv"
FNG_URL = "https://api.alternative.me/fng/?limit=0&format=json"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data"

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "bitcoin-timekippu-data-bot"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode()

def build_btc():
    """Bitstamp の日足を1000本ずつ取得して、2011-08-18 から昨日までの終値の配列を作る"""
    today = dt.datetime.now(dt.timezone.utc).date()
    ts = int(dt.datetime(BTC_START.year, BTC_START.month, BTC_START.day, tzinfo=dt.timezone.utc).timestamp())
    days = {}
    for _ in range(40):
        ohlc = json.loads(get(BITSTAMP.format(start=ts)))["data"]["ohlc"]
        if not ohlc:
            break
        for c in ohlc:
            d = dt.datetime.fromtimestamp(int(c["timestamp"]), dt.timezone.utc).date()
            if d < today:                       # まだ終わっていない今日の足は使わない
                days[d] = round(float(c["close"]), 2)
        last = int(ohlc[-1]["timestamp"])
        if last <= ts or dt.datetime.fromtimestamp(last, dt.timezone.utc).date() >= today - dt.timedelta(days=1):
            break
        ts = last + 86400
        time.sleep(0.5)
    if len(days) < 5000 or min(days.values()) <= 0:
        raise ValueError(f"データが少なすぎるか不正です（{len(days)}日）")
    start, end = min(days), max(days)
    closes, d, prev = [], start, None
    while d <= end:                             # 欠損日は前日終値で埋める
        prev = days.get(d, prev); closes.append(prev); d += dt.timedelta(days=1)
    return start, closes, end


def main():
    OUT.mkdir(exist_ok=True)
    btc_ok = True
    try:
        start, closes, prev = build_btc()
        (OUT / "btc-usd-daily.json").write_text(json.dumps({
            "source": "Bitstamp 公開API（BTC/USD 日足終値、UTC）",
            "sourceUrl": "https://www.bitstamp.net/api/",
            "start": start.isoformat(), "end": prev.isoformat(),
            "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
            "close": closes}, separators=(",", ":")))
        print("BTC", start, "→", prev, len(closes), "days, last closes:", closes[-3:])
    except Exception as e:
        btc_ok = False
        print("::error::BTC の取得に失敗しました（既存のデータはそのまま残します）:", e)
        start = dt.date.fromisoformat(json.loads((OUT / "btc-usd-daily.json").read_text())["start"])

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
    print("FX →", last_fx)
    if not btc_ok:
        sys.exit(1)

if __name__ == "__main__":
    main()

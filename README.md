# ビットコインタイムきっぷ — 同じ値段だった、あの日へ

いまのBTC価格（または好きな価格）と「おなじ値段だった過去の日」を探して、当時の自分のX投稿・界隈・ニュースへ飛べる静的Webアプリ。

## 構成

```
index.html              画面とCSS
i18n.js                 文言辞書（日本語・英語・韓国語）
app.js                  ロジック（データ取得・同価格帯検索・チャート・リンク生成）
data/btc-usd-daily.json BTC/USD 日次終値スナップショット（2011-08-18〜）
data/usd-fx-daily.json  USD/JPY・USD/KRW 日次レート スナップショット
data/fng-daily.json     恐怖・強欲指数（Alternative.me、2018-02〜）
og.png                  リンクプレビュー用画像
.github/workflows/      毎日 data/ を自動更新する GitHub Actions
scripts/build_data.py   スナップショット再生成（標準ライブラリのみ）
```

ビルド不要・依存ライブラリなし（Google Fonts のみ外部読み込み）。

## ローカルでの起動

`fetch()` で同梱JSONを読むため、ファイルを直接開くのではなく簡易サーバーで配信してください。

```bash
cd timekippu
python3 -m http.server 8000
# → http://localhost:8000/        （実データ）
# → http://localhost:8000/#demo   （デモモード：架空データ）
```

## デプロイ

静的ファイルをそのまま置くだけです。

- **GitHub Pages**：リポジトリに push → Settings → Pages → Branch: main / root
- **Cloudflare Pages / Vercel**：フレームワーク「なし」、ビルドコマンド空、出力ディレクトリ `/`

スナップショットを毎日更新したい場合は、GitHub Actions で `python3 scripts/build_data.py` を定期実行して commit してください（ライブ取得が成功する環境では必須ではありません）。

## 使用API・データ

| 用途 | ソース | 備考 |
|---|---|---|
| 過去の価格（ライブ） | [rcaljouw/btc-price-history](https://github.com/rcaljouw/btc-price-history)（Bitstamp日次、GitHub Actionsで毎日更新）の raw CSV | APIキー不要・CORS可。単一取引所の終値 |
| 過去の価格（予備） | 同梱 `data/btc-usd-daily.json` | 上記CSVのスナップショット |
| いまの価格・24h変動 | CoinGecko `simple/price`（無料・キー不要） | レート制限あり（目安：数十回/分） |
| いまの価格（予備） | Coinbase Exchange `products/BTC-USD/stats` | JPYは為替換算 |
| USD/JPY・USD/KRW | 同梱（FRB H.10、datasets/exchange-rates）＋ Frankfurter（ECB）で直近補完 | 休日は直前営業日レート |

取得の優先順：ライブ → 同梱スナップショット（実データ、日付を明示）→ デモ（架空と明示）。

## 実装済み

- 日本語・英語・韓国語の切替（ブラウザの言語で初期選択、選択は保存）
- 現在価格表示（JPY/USD/KRW切替、初期はJPY、24h変動 or 前日比、出典・更新時刻）
- 同価格帯検索：許容範囲（±0.5〜10%、初期±1%）、連続日のまとめ（途切れ2日以内は同一期間）、進行中期間の除外、代表日、経過日数、局面判定、はじめて到達／いちばん最近
- 局面判定：代表日の30日前終値からの変化率 ±10%（基準は画面に明記）。「その後30日」も参考表示
- 任意価格での検索
- チャート：長期チャート、行き先価格の水平線と許容範囲の帯、同価格帯マーカー（局面で色分け）、マーカー→きっぷへジャンプ、任意の日を選んでふり返り＆「この価格で探す」、期間切替（1年/3年/5年/2020〜/全期間）、対数目盛
- 自分のX投稿リンク（全投稿・写真・BTC関連・動画）、検索期間（当日/前後1・7・30日/その価格帯にいた期間）
- 当時の界隈（日本・海外のX）、BTCニュース（Google ニュース期間指定、日英）、その日のYahoo! JAPAN（Wayback Machine）、世界のできごと（Wikipedia Current events）、YouTube
- 比較：最大3時期を並べる／「上昇と下落をくらべる」自動ペア、前後90日の値動きミニチャート
- Xシェア（intent）・文章コピー、ユーザー名と設定の localStorage 保存
- スマホ対応、ダークモード、デモモード（`#demo`）

- シェア用きっぷ画像（ブラウザ内で生成、保存・端末共有・Xポスト）
- 価格入りURL（`?p=12000000&c=jpy&t=2`）とOGP画像
- 恐怖・強欲指数（当時といまを比較）、界隈の「強気な声／弱気な声」検索
- #あの日のわたし 企画（当時の自分の投稿URLを貼って引用ポスト）
- GitHub Actions で価格・為替・指数を毎日自動更新（サイトは自分のリポジトリのデータを優先して読む）
- Content-Security-Policy で読み込み先を制限

## 未実装（将来の拡張）

価格ごとの動的OGP画像、人生イベントのチャート表示、未来の自分への手紙、ローカル写真の撮影日抽出、Googleフォト/カレンダー/GitHub/Nostr 連携、Bitcoin Wrapped、韓国語・英語のネイティブチェック。

## 既知の制約

- 判定は**日次終値**。急落・急騰で日中だけ通過した価格はヒットしません（例：前日終値52,758→翌日45,414 の間の価格）。
- 価格はBitstamp単一取引所。初期（2011〜2013年頃）は他の指標価格と差があります。
- ライブ価格（CoinGecko）と過去の終値（Bitstamp）は出所が違うため、わずかな差が出ます。
- X検索の `since/until` はUTC基準。Xにログインしていないと検索結果が見られない場合があります。
- Google ニュースの期間指定は掲載日の判定がGoogle依存、YouTubeの `after:/before:` は非公式演算子で目安です。Wayback Machine は指定日にいちばん近い保存版を表示します。
- 当時の投稿内容や人々の感情は取得・推測していません（リンク先で確認する設計）。
- Claudeのアーティファクト上では外部通信が遮断されるため、同梱スナップショット（実データ）で動作します。

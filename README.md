# おえかき すいぞくかん（Oekaki Aquarium）

紙に手書きした絵をスマホ・タブレットのカメラで撮影すると、その端末の中だけで背景が切り抜かれ、画面の水族館を泳ぎ回る Web アプリです。

## プライバシーとセキュリティ
- **完全フロントエンド完結（サーバーレス・外部通信ゼロ）**
- 描いた絵やデータはすべて端末のブラウザ内（`IndexedDB`）のみに保存され、外部サーバーへ送信されることはありません。
- 外部 CDN やアクセス解析スクリプトは使用しておらず、`Content-Security-Policy (CSP)` によって外部通信を制限しています。

## ローカルでの起動・確認方法
ビルド不要のため、リポジトリ直下で簡易ローカルサーバーを起動するだけで確認できます。

```powershell
python -m http.server 8000
```

ブラウザで `http://localhost:8000/` を開いてください。

## GitHub Pages への公開方法
1. GitHub で Public リポジトリを作成し、このプロジェクトを push します。
2. リポジトリの **Settings → Pages** を開きます。
3. **Build and deployment → Source** を `Deploy from a branch`、Branch を `main` / `/ (root)` に設定して保存します。
4. 発行された HTTPS URL（`https://<ユーザー名>.github.io/<リポジトリ名>/`）をスマホ・タブレットで開くとカメラ撮影もそのまま利用できます。

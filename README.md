# スロット記録

iPhone のホーム画面から使う、パチスロの記録ツールです。

- 打っている最中：ゲーム数・ボーナス・小役・確定演出をカウントして、設定ごとの可能性（%）を表示
- 打ち終わったら：収支を記録して、月別・日別・店別・機種別に振り返り
- 機種ごとの設定別の数値は自分で登録（ゲーム数あたり・ボーナス回数あたり・確定演出に対応）
- オフラインで動作し、データは iPhone と自分の Google スプレッドシートに保存

**使う：** https://&lt;ユーザー名&gt;.github.io/slot-tracker/
**設定手順：** [docs/setup-guide.md](docs/setup-guide.md)

## 開発者向け

外部ライブラリなし・ビルド工程なしの静的サイトです。

```bash
npm test        # ロジックのテスト（node --test）
npm run e2e     # 画面の通しテスト（Playwright、iPhone サイズ）
```

- `js/` … 画面とロジック（`estimate.js` 設定推測、`money.js` 収支、`state.js` 保存、`sync.js` スプレッドシート同期）
- `gas/Code.gs` … スプレッドシートに貼る Apps Script
- `sw.js` … オフライン用 Service Worker。ファイルを増やしたら `APP_FILES` にも追加し、アプリのファイルを変えたら `npm run bump` で版を更新する（忘れるとテストが失敗します）
- 設計：`docs/superpowers/specs/`、実装計画：`docs/superpowers/plans/`

# timeline-board

concrnt のタイムラインを監視し、新着の投稿をカードとして画面内にバウンスさせるボード。イベント会場での投影用。

```
pnpm dev
```

`http://localhost:5173/?timeline=cckv://example.com/concrnt.world/communities/xxxx`

| パラメータ | 内容 |
| --- | --- |
| `timeline` | 監視するタイムラインの URI(必須) |
| `host` | 接続先サーバー。省略時はタイムラインの URI のドメイン |
| `ttl` | カードの滞留秒数(既定 60)。リプライが付くと延びる |
| `initial` | 起動時に出す直近の投稿数(既定 8、最大 16) |

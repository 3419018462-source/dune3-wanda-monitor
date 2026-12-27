# 华南MALL · 沙丘3 排片监测

实时监测 **万达影城华南MALL-IMAXGT激光店**（storeId=533）的《沙丘3》排片，出现新场次时通过 **Server酱** 推送到微信。

## 两种运行方式

### 方式一：GitHub Actions（推荐，关机也能收）

由 GitHub 的服务器定时检测，Mac 关机也不影响，微信照常提醒。

1. 在 GitHub 新建仓库（建议 **private**），不要勾选 README/.gitignore
2. 仓库 → Settings → Secrets and variables → Actions → New repository secret：
   - Name：`SERVERCHAN_SENDKEY`
   - Value：你的 SendKey（`SCT…` 开头那串）
3. 推送代码：
   ```bash
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```
4. 到 Actions 标签页 → 左侧「沙丘3 排片监测」→ Run workflow 手动触发一次，看日志确认「无新场次，跳过推送」即可。

检测间隔在 [.github/workflows/dune3.yml](.github/workflows/dune3.yml) 的 `cron` 里改：
- 默认每 30 分钟（私有仓库免费时长约 2000 分钟/月，30 分钟档 ≈ 1440 分钟/月，安全）
- 若仓库设为 **public**（不限时长），可改成 `*/5 * * * *` 做到 5 分钟级

### 方式二：本地运行（带网页）

零依赖，需要 Node.js 18+：

```bash
node server.mjs
```

打开 http://localhost:4321 查看实时排片；服务器后台每 60 秒检测，新场次推微信。
需要 `.env` 里有 `SERVERCHAN_SENDKEY`（已 gitignore，不会上传）。

> 注意：两种方式别同时开，否则新场次会收到**两条**重复提醒。用 GitHub Actions 时，本地 server 只在你临时想看网页时再启动。

## 只在新场次时提醒

- 首次运行：静默记录当前场次作为基线，不发消息
- 之后：只有**新增场次**才推微信；无变化则完全安静
- 连续 3 次抓取失败会推一条「监测异常」提醒（防止你以为没消息就是没场次）

## 数据来源与风险

数据来自万达电影 H5 的非公开排片接口 `cinema-api-prd-mx.wandafilm.com/showtime/by_cinema.api`，
签名算法（`MX-API` 请求头的 `check = MD5("Wanda1_3" + clientKey + ts + path + "?" + query)`）由前端 JS 逆向还原，
统一封装在 [lib/wanda.mjs](lib/wanda.mjs)。

该接口非官方公开 API，路径、字段、签名可能随时变化或被封堵；请勿高频请求，仅作个人观影参考，
购票请以官方 App / 小程序为准。

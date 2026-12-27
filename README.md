# 华南MALL · 沙丘3 排片监测

实时监测 **万达影城华南MALL-IMAXGT激光店** 的《沙丘3》排片，放票后自动提醒（页面内弹窗 + 浏览器通知）。

## 运行

零依赖，需要 Node.js 18+（自带 `fetch`）：

```bash
node server.mjs
```

打开 http://localhost:4321

## 说明

- 目标影院：`storeId = 533`（万达影城华南MALL-IMAXGT激光店），影片关键字：`沙丘3`
- 可通过环境变量覆盖：`WANDA_STORE_ID`、`WANDA_MOVIE`、`PORT`
- 页面默认每 1 分钟自动刷新，可改为 30 秒 / 5 分钟 / 关闭
- 检测到**新场次**（新的 showtimeId）时弹窗并触发浏览器通知

## 数据来源与风险

数据来自万达电影 H5 的非公开排片接口 `cinema-api-prd-mx.wandafilm.com/showtime/by_cinema.api`，
签名算法（`MX-API` 请求头中的 `check = MD5("Wanda1_3" + clientKey + ts + path + "?" + query)`）由前端 JS 逆向还原。

该接口非官方公开 API，路径、字段、签名可能随时变化或被封堵；请勿高频请求，仅作个人观影参考，
购票请以官方 App / 小程序为准。

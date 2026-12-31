# 模板基线

2026-12-31 在 macOS arm64、Node 26.15.1、npm 11.21 上记录。开始时 main 无提交，无业务代码。独立临时目录执行以下命令。

```sh
npm exec --yes create-emdash@1.8.0 -- chiehark-website --template cloudflare:blog --pm npm --no-install --yes --no-sandboxed-plugins
cd chiehark-website
npm install --no-fund --no-audit
find src -type f -print0 | xargs -0 wc -l
npm run build
npm run typecheck
npm run dev -- --port 4343
```

Cloudflare Blog 模板使用 Astro 7.5.5、@astrojs/cloudflare 15.0.1、EmDash 1.8.0。20 个 src 文件合计 5,248 物理行，含注释和空行。原生构建单次报告 8.40 秒，检查 21 文件，0 错误、0 警告、0 提示。本地 D1 运行 102 个 EmDash 迁移。使用原生开发测试会话创建草稿，读取单篇、修订、媒体列表、仪表板均返回 200。发布后数据库状态为 published、version 为 2 并生成 live_revision_id。日历缺少时间范围时返回 400。未测试模板的定时执行或实际上传。

这些数据记录上游起点。性能与有效行数验收须冻结功能完整的初版，在相同环境、数据集、权限、并发和响应校验下重新取样。

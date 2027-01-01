# Chiehark Website

[![Verify](https://github.com/Chiehark/Chiehark-Website/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/Chiehark/Chiehark-Website/actions/workflows/verify.yml) [![MIT](https://img.shields.io/badge/license-MIT-91335b)](LICENSE)

[English](README.en.md) · [验证记录](verification/REPORT.md) · [部署与恢复](verification/DEPLOY.md)

一个中英文个人博客、仅限邀请的账号中心和原生 EmDash 编辑后台。博客和仪表板位于主域，账号中心位于独立子域，三者共用 Better Auth 会话。

| 入口 | 可以做什么 |
| --- | --- |
| [Chiehark Blog](https://chiehark.com/zh/) | 浏览精选与最新文章，切换中英文，按关键词、主题和日期检索。游客可读评论，成员可收藏、发表评论和回复。 |
| [Chiehark Account](https://account.chiehark.com/zh/) | 管理个人资料、语言和外观、登录方式、设备、数据导出与注销。管理员还可发出、撤销邀请和分配角色。 |
| [EmDash Dashboard](https://chiehark.com/zh/admin/) | 编辑稿件、上传媒体、送审、发布和排期。首页按角色突出个人草稿、待审版本或站点管理任务。 |

## 外观和社交主页

博客与账号中心共用一套字体、控件和浅色、深色、跟随系统三种模式。选择“减少动态效果”后，页面保留状态变化，关闭装饰动效。编辑后台沿用原生 EmDash 的路由、角色权限和数据。

在 EmDash 站点设置中填写社交账号或对应平台的 HTTPS 主页地址。两个站点的页脚按顺序显示 X、GitHub、Facebook、Instagram、YouTube 和 LinkedIn 中已配置的平台。空值、无效地址和其他域名会被忽略。个人 GitHub 主页和项目源码是两个独立入口。

## 本地运行

使用 Node.js 26 和 npm 11。以下命令使用本地 Cloudflare 模拟环境，加载四组双语示例文章，不需要云账号。

```sh
git clone https://github.com/Chiehark/Chiehark-Website.git
cd Chiehark-Website
npm ci
npm run check
npm run local:preview
```

1. 打开 [登录页](http://localhost:4321/account)，输入 `admin@example.test` 并请求邮件登录链接。
2. 在本机终端运行 `npm run mailbox`，打开最新的一次性链接。链接有效期为 15 分钟。测试信箱只在本地工作，不会发送真实邮件。请勿分享终端输出。
3. 在账号中心邀请另一个以 `@example.test` 结尾的地址并分配角色。使用独立浏览器会话登录，运行 `npm run mailbox -- writer@example.test` 查看指定收件人的最近一封邮件。
4. 运行 `npx astro preview stop` 停止预览。开发时可运行 `npm run dev`，在新数据库上另开终端执行 `npm run setup`。

本地预览使用 `http://localhost:4321`。首次运行会生成忽略提交的 `.dev.vars`，初始化本地 D1、R2 与管理员邀请。请勿将本地测试数据、信箱或密钥用于线上环境。

## 创作与权限

- **成员**可阅读、评论和收藏。两个语言版本共享同一组收藏和评论。
- **投稿者**在后台管理自己的稿件，提交指定版本供编辑审核。修改后需重新送审。**作者**可直接发布自己的文章。两者看不到同级成员的私稿。
- **编辑**处理待审稿件并管理内容。**管理员**还可管理成员和站点。敏感操作要求再次验证。
- 文章发布后定时任务可生成另一种语言的译文。未配置翻译服务或任务尚未完成时展示原文。已发布的人工译文优先。
- 注销前可分别选择匿名保留或移除已发布内容、评论。账号删除后，其他成员的回复保留。

## 登录与头像

- 中文和英文入口分别以 `/zh/` 和 `/en/` 开头。旧链接会跳转，接口与 OAuth 回调地址保持不变。
- 正式站请求邮件登录链接时会校验 Turnstile。通行密钥和文章阅读无需此步骤。只有部署者配置了相应凭据，界面才会显示 Google 或 GitHub 按钮。已有成员可在「登录与安全」中主动关联身份。
- 在「个人信息」中选择 JPG、PNG 或 WebP，最大 8 MB。在设备上缩放和预览后，浏览器只提交 160 × 160 像素，服务端重新编码为 PNG。公开评论使用上传的头像。移除或替换后，原上传地址不再提供图片。

## 开发与复验

项目从 [EmDash Cloudflare Blog 模板](https://github.com/emdash-cms/emdash/tree/9787470108ded8a82d9a10b15e5953044ea48c46/templates/blog-cloudflare) 起步，使用 Astro、React、[Better Auth](https://better-auth.com/docs/integrations/astro)、Cloudflare Workers、D1 与 R2。安装和构建时，`scripts/integrate.mjs` 对锁定的 EmDash 版本接入统一认证、查询范围和后台扩展。上游代码不匹配时会停止，升级依赖前须重新核对并跑测试。

```sh
npm run scheduled
npm run integration
npx playwright install firefox webkit
npm run e2e
npm run e2e:cross
npm run count
npm run check:public
```

`scheduled` 在隔离的 Miniflare 实例中运行刚构建的 Worker。集成、浏览器和性能测试会写入样本数据，只在独立测试副本中执行。开发机默认使用 Chrome。安装 Playwright Chromium 后可运行 `CI=1 npm run e2e`。跨浏览器测试使用 Firefox 和 WebKit。虚拟通行密钥测试依赖 Chrome DevTools Protocol，仅在 Chrome 或 Chromium 中执行。

执行 `node --test benchmarks/catalog.mjs` 可在临时数据库中测试 1,200 篇双语长文的检索和分页。用 `node benchmarks/run.mjs --load 5 2,6,12 2` 对七项操作逐项进行固定到达率试测。测试条件、漏发次数和原始样本见[验证记录](verification/REPORT.md)。

## 正式站点

[Chiehark Blog](https://chiehark.com/zh/) 和 [Chiehark Account](https://account.chiehark.com/zh/) 共用同一个 Worker。[原生仪表板](https://chiehark.com/zh/admin/) 需要创作权限。英语界面使用本地加载的 Google Sans，中文使用 Noto Sans SC，图标来自 Material Symbols。

执行 `npm run build:live` 再执行 `node --test tests/domains.mjs` 可在本地验证正式域名规则和草稿隔离，不会连接真实用户数据库。此构建指定上述两个域名。复用项目请先阅读[部署说明](verification/DEPLOY.md)，替换域名及 Cookie 范围。日常本地开发使用 `npm run build`。

## 授权与品牌

项目代码采用 [MIT](LICENSE) 许可。字体与图标来自 Google Fonts 和 Material Symbols，各自的许可证见 [public/licenses](public/licenses)。公开仓库使用原创花朵图标。私有展示素材不随源码分发，也不包含在 MIT 许可中。拥有相应展示授权的部署者可以在构建前将自有图片放到 `public/brand/logo.png`，该路径已被 Git 忽略。

# Cloudflare 发布与恢复

此清单区分可重复的本地试运行和实际云端操作。公开仓库不含生产配置。首次上线前，在隔离的测试环境以相同的功能开关、独立的 D1、R2、Durable Objects 和测试身份完成验收。

## Chiehark 双域名配置

正式构建在同一个 Worker 上绑定 `chiehark.com` 和 `account.chiehark.com`，关闭 Workers.dev 及版本预览 URL，启用邮件、AI 和每分钟维护。博客和后台使用主域。登录、OAuth 回调与通行密钥操作使用账号子域。严格限制写请求的 Origin，只有两个指定 HTTPS 来源可参与会话。会话 Cookie 以 chiehark.com 为 Domain，部署者需保持所有子域受控。独立部署先修改[域名规则](../src/utils/origins.ts)、[认证配置](../src/server/auth.ts)、[域名测试](../tests/domains.mjs)及 [Worker 配置](../cloudflare.config.ts)。

1. 设置 `BETTER_AUTH_URL=https://account.chiehark.com`。在仓库之外或 Git 忽略的私有目录创建权限受限的部署密钥 JSON，包含此地址、`CK_SETUP_KEY`、`BETTER_AUTH_SECRET`、`EMDASH_ENCRYPTION_KEY`、`TURNSTILE_SECRET` 和已验证域名的 `EMAIL_FROM`。保留加密密钥以便更新。需要 OAuth 时才启用下表对应的构建变量并加入凭据，回调地址使用账号子域。
2. 先运行 `npm run build:live` 和 `node --test tests/domains.mjs`。构建临时生成仅草稿种子，保留原始模板。正式数据库首次初始化使用不带 `--empty` 的 setup，以草稿导入四组示例。后续构建不会改写已有文章。
3. 核对当前 Cloudflare 账号、发信域名、计划和目标资源后，在受控终端运行 `npx cf deploy --prebuilt --secrets-file "$SECRETS_FILE"`。不要用普通本地构建覆盖它。使用上述地址和初始化密钥运行 `npm run setup -- "$ADMIN_EMAIL"`。确认域名、会话、首次管理员邀请、公开列表和草稿状态，核对完毕后轮换初始化密钥。
4. 单独使用 `npm run build` 恢复本机开发配置。不要向生产环境上传测试信箱、预览状态或授权原图。

## 账号、头像与验证

- 博客和仪表板分别使用 `/{lang}/` 和 `/{lang}/admin/`。账号及邀请使用账号子域的 `/{lang}/` 和 `/{lang}/invite/`。语言为 `zh` 或 `en`。回调保持 [Google](https://account.chiehark.com/api/auth/callback/google) 和 [GitHub](https://account.chiehark.com/api/auth/callback/github) 各自的非本地化路径。在控制台按下表配置，勿将客户端密钥提交到 Git。
- 正式构建引用 [Turnstile 公钥](../src/server/turnstile.ts)，私钥保存在 Worker 的 `TURNSTILE_SECRET`。独立部署需同时替换两者并调整站点名单、预期主机及测试。只验证请求登录邮件的 `login` 动作。用 [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) 校验成功、主机和动作。缺少凭据、超时、重复令牌或响应跳转都拒绝发信。测试通过 Miniflare 模拟外部服务，线上另行验证。
- 仅在 Cloudflare 入口使用 [CF-Connecting-IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip) 区分 [Better Auth 的限流请求](https://better-auth.com/docs/concepts/rate-limit)。本地模拟环境使用各自独立的测试数据库。自建反向代理需要先确定可信来源。
- 升级前在目标 D1 核对 `ck_schema` 并备份。应用 [0006.sql](../migrations/0006.sql) 及对应的迁移记录后，再启用上传和评论头像。回退应用可保留该表和触发器。删除表会丢失用户头像。保留之前已绑定的密钥，首次部署时单独配置所有所需密钥。

## 自定义环境配置

1. 核对 [Cloudflare 配置](../cloudflare.config.ts) 中的 Worker、D1、R2、Durable Object 所属 Worker 及每分钟的计划任务。为不同环境选择独立名称。检查用量、邮件收件范围和 AI 预算，避免意外占用正式资源。
2. 自定义单来源模式选择一个 HTTPS 来源。将不带末尾斜杠的来源设为 `BETTER_AUTH_URL`。使用独立的随机值配置 `BETTER_AUTH_SECRET` 和 `CK_SETUP_KEY`，初始化密钥至少 32 个字符。用 EmDash 密钥生成器生成 `EMDASH_ENCRYPTION_KEY`，保留离线备份。密钥使用 [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) 管理。
3. 仅在受控构建环境提供授权的 `public/brand/logo.png`。检查静态资源清单，禁止出现原图、测试图片、数据库、导出包或浏览器状态等额外文件。
4. 在构建前选择下表的功能开关。部署前保持入口受限，确认邮件、账号回调和资源绑定已准备好。不要在生产设置 `LOCAL_MAILBOX`。

| 构建环境变量 | Worker 绑定或密钥 | 验证 |
| --- | --- | --- |
| `CK_MAIL=1` | `EMAIL` 与 `EMAIL_FROM` | [验证发信域与收件范围](https://developers.cloudflare.com/email-service/get-started/send-emails/)。在授权测试邮箱核对邀请、一次性登录和二次验证。 |
| `CK_GOOGLE=1` | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | 在 Google OAuth 应用登记同源 `/api/auth/callback/google`。 |
| `CK_GITHUB=1` | `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET` | 在 GitHub OAuth 应用登记同源 `/api/auth/callback/github`。 |
| `CK_TRANSLATE=1` | `AI` | 用中英测试稿实测 Workers AI，检查语言、超时、重试、撤稿和人工译文优先级。 |

## 自定义单来源首次初始化

在配置了目标环境的受控终端中构建并部署，核对实际绑定以及项目的 Cloudflare 账号。以下部署命令会修改云端资源。

```sh
CK_MAIL=1 CK_GOOGLE=1 CK_GITHUB=1 CK_TRANSLATE=1 npm run deploy
npm run setup -- "$ADMIN_EMAIL" --empty
```

运行初始化时，进程环境须已安全提供远端 `CK_SETUP_KEY`、`BETTER_AUTH_URL` 和已确认的首位管理员邮箱 `ADMIN_EMAIL`。不得复用本机 `.dev.vars`。脚本先调用 EmDash 初始化，再按文件顺序应用 [SQL 迁移](../migrations)。`--empty` 跳过演示内容。首位管理员获得七天的登录资格，需要主动请求登录邮件。完成首次验证后轮换初始化密钥。

检查未受邀用户、过期邀请、已撤销设备、普通成员和编辑的权限。验证公开文章、非公开修订、图片变换、RSS、日历、排期、翻译、注销与媒体清理。实际发送邮件和真实身份验证应使用明确授权的测试账号。通过前保持入口受限。

## 变更与恢复

发布前留存提交号、构建标识、兼容配置、D1 恢复点、媒体清单与可恢复的对象副本。迁移先增后改。在隔离副本上验证旧版对迁移后数据的读写。记录恢复耗时和差异。

出现数据泄露或错误写入时暂停相关入口和任务。应用兼容时[回退 Worker](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)，另行在隔离环境验证 [D1 恢复](https://developers.cloudflare.com/d1/reference/time-travel/)与媒体副本。先核对已经失效的会话、已撤销权限、已注销身份、已撤稿文章和删除队列，再验证当前发布版本、待审修订和双语互动，最后恢复流量。

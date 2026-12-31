# Cloudflare 发布与恢复

此清单区分可重复的本地试运行和实际云端操作。公开仓库不含生产配置。首次上线前，在隔离的测试环境以相同的功能开关、独立的 D1、R2、Durable Objects 和测试身份完成验收。

## 配置

1. 核对 [Cloudflare 配置](../cloudflare.config.ts) 中的 Worker、D1、R2、Durable Object 所属 Worker 及每分钟的计划任务。为不同环境选择独立名称。检查用量、邮件收件范围和 AI 预算，避免意外占用正式资源。
2. 确定唯一 HTTPS 来源。将不带末尾斜杠的来源设为 `BETTER_AUTH_URL`。使用独立的随机值配置 `BETTER_AUTH_SECRET` 和 `CK_SETUP_KEY`，初始化密钥至少 32 个字符。用 EmDash 密钥生成器生成 `EMDASH_ENCRYPTION_KEY`，保留离线备份。密钥使用 [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) 管理。
3. 仅在受控构建环境提供授权的 `public/brand/logo.png`。检查静态资源清单，禁止出现原图、测试图片、数据库、导出包或浏览器状态等额外文件。
4. 在构建前选择下表的功能开关。部署前保持入口受限，确认邮件、账号回调和资源绑定已准备好。不要在生产设置 `LOCAL_MAILBOX`。

| 构建环境变量 | Worker 绑定或密钥 | 验证 |
| --- | --- | --- |
| `CK_MAIL=1` | `EMAIL` 与 `EMAIL_FROM` | [验证发信域与收件范围](https://developers.cloudflare.com/email-service/get-started/send-emails/)。在授权测试邮箱核对邀请、一次性登录和二次验证。 |
| `CK_GOOGLE=1` | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | 在 Google OAuth 应用登记同源 `/api/auth/callback/google`。 |
| `CK_GITHUB=1` | `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET` | 在 GitHub OAuth 应用登记同源 `/api/auth/callback/github`。 |
| `CK_TRANSLATE=1` | `AI` | 用中英测试稿实测 Workers AI，检查语言、超时、重试、撤稿和人工译文优先级。 |

## 首次初始化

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

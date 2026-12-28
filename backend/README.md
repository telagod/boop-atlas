# 公开投票与统计 API

原生 Cloudflare Worker + D1，为 GitHub Pages 提供共享持久化数据。前端只需要公开 HTTPS API 地址，不包含服务密钥。生产配置、数据库标识与限流盐只在私有部署环境保存，切勿提交。

## API

所有响应为 JSON，包含 `ok`。失败有明确 HTTP 状态与 `error`，不会返回伪造的零值。

- `GET /stats`：返回 `startedAt`、`totals: { visits, votes, downloads, singles, jpg, png }`、`photos: { [id]: {votes, downloads} }` 和 `myVotes`。可选 `X-Boop-Voter` 请求头为当前浏览器自己的 UUID v4，仅返回该浏览器的已投票图片 ID。
- `POST /vote`：`{photoId, voterId, voted: true | false}`。设置投票的目标状态，支持重复请求；响应 `{ok, photoId, voted, votes}`。
- `POST /event`：访问 `{eventId, type: "visit"}`；单图 `{eventId, type: "download", photoId}`；整包 `{eventId, type: "download", bundle: "jpg" | "png"}`。`eventId` 为 UUID v4，单次主动操作只生成一个，同一操作的重试必须复用它。响应 `{ok, counted, totals, photo?: {id, downloads}}`。重复事件不重复计数；同一 ID 对应不同内容返回 409。

`downloads` 是单张与两种整包的主动发起次数之和，并非文件数或成功保存到磁盘次数。页面仅在实际打开时发送一次访问事件；预览、渲染、筛选、投票和图像预加载不产生访问或下载。客户端不能因为统计失败而阻止原始下载。

## 数据与边界

- 投票表以图片 ID + 匿名浏览器 UUID 的 SHA-256 为唯一键；浏览器原始 UUID 不入库。只有投票关系，没有设备、位置、浏览记录或用户画像字段。清除浏览器存储后视为新的匿名浏览器，此方案不能识别人或严格防刷。
- D1 事务和触发器同步更新汇总，唯一约束防重复；撤票与重复撤票不会产生负数。
- 事件只保留随机事件 ID、类型及必要的图片 ID，保证跨请求幂等；不保存访问者身份。
- POST 仅允许本站 Origin；有完整 Referer 时限制到 `/boop-atlas/`。这是浏览器源站限制，不能代替身份认证，非浏览器可伪造来源。
- 每来源网络地址每分钟最多 120 次写入请求，D1 原子计数。库中只保留带秘密盐且按分钟变化的地址摘要，最长约两分钟后由后续写入清理；不保留原始 IP。不将请求正文或访客标识写入 Worker 应用日志。托管服务本身的基础网络处理仍适用其服务条款。
- 头像白名单直接来自 `catalog.js`；移除或标记 `withdrawn: true` 的图会拒绝新投票 / 下载事件，历史 D1 数据保留。新批准的 `c0001` 等 ID 加入目录并重新部署 Worker 后即可使用；首个真实操作自动建立该图的计数行，无需灌入示例数据。
- 服务达到免费额度或故障会明确返回 503；前端应显示“统计暂不可用”，原图库和直链下载继续工作。没有付费升级或自动扩容配置。

## 私有部署

使用 Node.js 22+ 与 Wrangler 4。以下命令均从**仓库根目录**执行，只操作本项目的 Worker 与 D1。已部署站点的日常维护应复用已有的私有生产配置，不重新创建数据库或 Worker，也不改动其他项目的路由、域名或计费设置。

### 准备私有配置

首次独立安装才需要在已有免费账户中创建本项目专用资源。将 `backend/wrangler.example.toml` 复制到 Git 目录外，私下填写本项目 Worker 名称、账户选择信息和唯一 `DB` 绑定对应的 D1 标识；设置文件权限为仅本人可读。生产 / 隔离测试各用一个独立配置文件和独立数据库，生产配置不设置 `TEST_ORIGIN`。保留示例中的 `workers_dev = true` 及关闭应用日志的设置，不填不需要的其他绑定或路由。

下面的 `/private/...` **只是占位路径**，请替换为自己已有的私有生产配置绝对路径；不要改成仓库里的文件，也不要把真实配置内容、资源标识或终端输出粘贴进公开 Issue。Cloudflare 登录 / 环境凭据由维护者在私有环境配置，前端与 Git 中不存服务密钥。

```sh
BOOP_DEPLOY_CONFIG='/private/boop-atlas/wrangler.production.toml'
chmod 600 "$BOOP_DEPLOY_CONFIG"
```

执行任何远端命令前，在私下核对该文件的 Worker 名称属于本项目，且 `[[d1_databases]]` 中 `binding = "DB"` **只指向本项目生产库**。以下命令总是显式传入该配置与 `DB` 绑定，不依赖当前目录自动发现配置，也不传其他数据库名称。测试时改用独立测试配置，不要把生产配置拿去运行验收脚本。

### 首次初始化与发布

只在新库首次初始化时执行下面的 SQL；它使用 `CREATE ... IF NOT EXISTS` 和 `INSERT OR IGNORE`，生成真实起始时间和零计数，不清空历史表。目录新增投稿不需要再次初始化。

```sh
npx wrangler d1 execute DB --remote --config "$BOOP_DEPLOY_CONFIG" --file "$PWD/backend/migrations/0001_stats.sql"
```

发布入口必须显式写成 `backend/worker.js`。私有配置搬到 Git 外之后，示例中的 `main = "worker.js"` 会相对于**配置所在目录**解析；下面的 positional 入口覆盖它，并由 Wrangler 一并打包 `../catalog.js`。

```sh
npx wrangler deploy backend/worker.js --config "$BOOP_DEPLOY_CONFIG"
```

首次发布后，为这个 Worker 设置 `RATE_SALT`。运行以下命令，在 Wrangler 的隐藏输入提示中填入新生成的随机私密值；不要把值写进命令行、`vars`、源码或文档。`secret put` 会立即发布含该秘密绑定的版本；在它就绪之前，不要把前端切到这个新 API。日常更新保留已有秘密绑定，无须每次重新设置。

```sh
npx wrangler secret put RATE_SALT --config "$BOOP_DEPLOY_CONFIG"
```

将完成部署的**公开 HTTPS API 地址**写入前端 `config.js`，其余账户和数据库标识仍留在私有环境。上线后可以 GET `/stats` 只读核对服务与起始时间；GET 不增加访问或下载量，不要用生产 POST 作为测试数据。

### 后续更新与投稿同步

先在独立测试配置 / 数据库验证，再从已审查的同一份源码更新生产。普通代码或 catalog 更新只需重新运行上述 `wrangler deploy backend/worker.js --config ...`，无需新建数据库、运行初始化或重设 `RATE_SALT`。如未来确有新增结构迁移，审核具体 SQL 后才对指定库执行，不通过删表或重建来更新。

Worker 直接导入 `catalog.js`，所以新增审核通过的 `c0001`、修改条目的 `withdrawn` 状态或移除条目后，都要重新部署 Worker 才会更新允许列表；不维护另一份手工 ID 列表。新增图的首个真实投票 / 下载事务自动建立计数行；撤下条目拒绝新写入，但既有 D1 行和事件保留。按[投稿维护流程](../CONTRIBUTING.md)发布 Pages，并在前台公开新头像前确保后端已经识别同一 ID，避免一端先行导致暂时无法投票。

Wrangler 的命令语法参见 [Worker 部署与秘密绑定](https://developers.cloudflare.com/workers/wrangler/commands/workers/) 和 [D1 命令](https://developers.cloudflare.com/d1/cli-commands/)。

## 隔离验收

Node.js 22+ 可直接运行，无需安装测试依赖：

```sh
node backend/test-api.mjs https://boop-atlas-public-api-test.YOUR-SUBDOMAIN.workers.dev
```

脚本主动拒绝生产 Worker 地址。它验证两个匿名会话的投票与撤回、16 并发幂等请求、四类事件、非法输入 / 来源 / 方法、CORS、读取不计数和 429 限流。隔离测试会留下访问和下载事件，不能在生产运行；投票会撤回。请确保没有其他测试同时写同一个测试库，以免相对计数互相干扰。

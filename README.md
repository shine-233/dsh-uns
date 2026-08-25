# dsh-uns

DeepSeek Harness 插件：让 dsh agent 通过一套统一工具读写工业 UNS（统一命名空间）数据。支持双后端：

- **supOS / Open supOS**（REST `/open-api` + WebSocket 订阅）
- **UMH Core**（Redpanda Kafka 直连 + Schema Registry，支持 SASL/TLS）

> v0.3 依据 supOS 社区版源码完成逐 DTO 对账（`UnsTreeCondition` / `UpdateFileDTO` / `HistoryValueRequest` / `UnsWebsocketHandler`），修正了 v0.2 及以前 write/history 两处协议错误，watch 从 MQTT 改为平台自带 WS 订阅（不再依赖 EMQX 地址配置）。

## 安装

```sh
dsh plugin --profile web add github:shine-233/dsh-uns
```

研究档案与技术决策见主页仓 [shine-233/dsh-industrial](https://github.com/shine-233/dsh-industrial)。

## 配置（`~/.dsh/settings.yaml` 或 profile 配置）

```yaml
dsh-uns:
  provider: supos          # 或 umh
  enableManagement: false  # true 时注册 uns_admin（节点/模板/标签管理，破坏性操作）
  supos:
    apiUrl: http://your-supos-host   # 能访问 /open-api 的入口（WS 订阅同址，apikey 走查询参数）
    apiKey: your-kong-key-auth-key
    timeoutMs: 15000
    writeField: value                # 写值时默认字段名
  umh:
    brokers: ["127.0.0.1:9092"]      # UMH Core 的 Redpanda
    schemaRegistryUrl: http://127.0.0.1:8081
    clientId: dsh-uns
    requestTimeoutMs: 10000
    sasl:                            # 可选：开启 Kafka 认证后自动启用 TLS
      mechanism: scram-sha-256       # plain | scram-sha-256 | scram-sha-512
      username: your-user
      password: your-pass
    tls:                             # 可选：单独控制 TLS（对象形式可关证书校验）
      rejectUnauthorized: true
```

## 工具

| 工具 | 说明 | supOS 实现 | UMH 实现 |
|---|---|---|---|
| `uns_browse` | 三种模式：`search` 关键字检索 / `children` 列某节点直接子级 / `tree` 整棵层级树 | `POST condition/tree`（`keyword`/`parentId=0` 根节点/递归下钻） | 从 `umh.v1.*` topic 按段重建 ISA-95 位置链 + 契约 + 位号树 |
| `uns_read` | 批量读实时值 | `POST batchQuery/byPath`（路径数组） | 全分区 seek 到 end-1 读最新（多分区安全） |
| `uns_write` | 写值：单点或批量（`writes` 数组） | 自动 path→alias 解析（带缓存）后发 `UpdateFileDTO{alias,data}`（单次上限 100） | 按 topic 分组批量 produce `{timestamp_ms,value}` |
| `uns_history` | 历史查询 | `HistoryValueRequest{select:[alias], where:{and:{time:{gte,lte ISO}}}, limit, order, fill?, groupBy?}` | 未实现（需外接 TimescaleDB，报提示） |
| `uns_watch` | 有界时间窗订阅实时流 | **WebSocket** `/open-api/uns/ws`：cmd=1 按别名订阅 + ping/pong 心跳 + cmd=3 值推送 | Kafka consumer 限时消费 |
| `uns_describe` | 位号字段/契约详情 | `GET /open-api/uns/file/byPath` | Schema Registry subject |
| `uns_admin` | 管理面（**默认关闭**，`enableManagement: true` 且 provider=supos 才注册）：节点/模板/标签 CRUD、schema 查询、打标/摘标 | `POST|PUT|DELETE /open-api/uns/{folder,file,template,label}…`、`/batch/alias`、`/batch/makeLabel`、`/cancelLabel/{alias}`、`/{kind}/schema` | 不适用（UMH 本地无管理 API） |

协议依据（社区版源码）：`UnsTreeCondition.java`（browse）、`UpdateFileDTO.java`（写值为 `{alias, data:Map}`，非 path）、`HistoryValueRequest.java` + `UnsDataService.trans2Where/trans2Select`（历史为类 SQL 模型，时间过滤走 `where.and.time.{gte,lte}`，值为 ISO-8601 UTC，见 `WhereCondition.setTime(Instant)`）、`UnsWebsocketHandler` + `WebsocketService.handleCmdMsg`（WS 订阅 cmd=1/推送 cmd=3/ping-pong）、`CreateFileDto`/`CreateFolderDto`/`UpdateFileDto`/`BatchRemoveUnsDto`/`CreateTemplateVo`/`UpdateTemplateDto`/`CreateLabelDto`/`MakeLabelDto`（管理面）。

`uns_admin` 动作一览：`get_schema` / `create_folder` / `create_file` / `update_node` / `remove_nodes` / `list_templates` / `describe_template` / `create_template` / `update_template` / `delete_template` / `list_labels` / `create_label` / `update_label` / `delete_label` / `make_labels` / `cancel_labels` / `query_blob`（BLOB 字段值读取，`FileBlobDataQueryDto{fileAlias,eqConditions}`）/ `event_subscribe`（外部事件主题有界订阅，事件 WS `/open-api/uns/event/ws` cmd=5；服务端未实现 cmd=6 发布）。文件 dataType：1 时序、2 关系、3 实时计算、4 历史计算、5 聚合、6 时序引用；字段类型：int/long/float/string/boolean。

### open-api 全量对账结论（2026-08-25，逐 Controller 扫描）

`/open-api/**` 共 40+ 端点已全部核对：UNS 数据面（树/详情/读写/历史/blob）+ 管理面（节点/模板/标签/schema）+ 两个 WS 订阅通道均已封装或明确排除。**明确不封装**（非工业数据面或风险项）：`/open-api/rest/sql`（任意 SQL 直通，R4）、`/open-api/user/*`、`/open-api/todo/*`、`/open-api/plugin/uploadPlugin`、`/open-api/systemConfig`、`/open-api/menu`、`/open-api/auth/v2/oauth2/token`（平台业务与治理面）。`/open-api/uns/file/batchUpdate` 与 `current/batchUpdate` 为同 DTO 重复路由，`GET batchQuery` 为 byPath POST 的等价变体，不重复封装。

## 已知边界

- `children` 模式的 supOS 父节点需要数字节点 `id`（来自 browse/tree 返回的 `id` 字段），路径别名不能当父级查询。
- supOS 写值与历史查询都按**别名**（SA 开头的稳定 ID）寻址，插件自动做 path→alias 解析并缓存；新建位号后需失效缓存（重启 profile）。
- WS 订阅的鉴权走 Kong key-auth 查询参数（`?apikey=`），若部署关掉了 `key_in_query` 需自行调整。
- UMH 的 Kafka advertised 地址是 `127.0.0.1:9092`，插件需与 umh-core 同主机运行。
- UMH `_xxx_v1` 契约受 Schema Registry 校验，写入不合规 payload 会被下游拒绝；写 `_raw` 无约束。
- 尚未封装的平台能力：`/open-api/rest/sql` 直通（任意 SQL，风险项 R4，明确不做）；计算型文件的 `refers/expression/frequency` 高级创建参数未暴露（基础创建已覆盖，需要时经 `uns_admin` 的 fields 透传扩展）。

## 开发

```sh
pnpm install        # harness 依赖为 optional peer，由 dsh 宿主提供
pnpm run build      # 输出 lib/
pnpm test           # node:test + tsx，纯函数与工具定义层全覆盖
```

本地类型检查使用 `src/shims.d.ts` 模拟 `@deepseek-ai/*` API；在真实 dsh checkout 内联调时以宿主模块为准。

# dsh-uns

DeepSeek Harness 插件：让 dsh agent 通过一套统一工具读写工业 UNS（统一命名空间）数据。支持双后端：

- **supOS / Open supOS**（REST `/open-api` + EMQX MQTT）
- **UMH Core**（Redpanda Kafka 直连 + Schema Registry，支持 SASL/TLS）

## 安装

```sh
dsh plugin --profile web add github:shine-233/dsh-uns
```

研究档案与技术决策见主页仓 [shine-233/dsh-industrial](https://github.com/shine-233/dsh-industrial)。

## 配置（`~/.dsh/settings.yaml` 或 profile 配置）

```yaml
dsh-uns:
  provider: supos          # 或 umh
  supos:
    apiUrl: http://your-supos-host   # 能访问 /open-api 的入口
    apiKey: your-kong-key-auth-key
    mqttUrl: mqtt://your-emqx:1883   # uns_watch 需要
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
| `uns_read` | 批量读实时值 | `POST /open-api/uns/file/current/batchQuery/byPath` | 读每主题最后一条（seek 到 end-1） |
| `uns_write` | 写值：单点或批量（`writes` 数组） | `batchUpdate`（单次上限 100，超出显式拒绝） | 按 topic 分组批量 produce `{timestamp_ms,value}` |
| `uns_history` | 历史查询 | `POST /open-api/uns/file/history/batch/query` | 未实现（需外接 TimescaleDB，报提示） |
| `uns_watch` | 有界时间窗订阅实时流 | MQTT 订阅 `path/#` | Kafka consumer 限时消费 |
| `uns_describe` | 位号字段/契约详情 | `GET /open-api/uns/file/byPath` | Schema Registry subject |

supOS browse 请求体已按社区版源码核对为 `{searchType, keyword, parentId, pageNo, pageSize}`（`UnsTreeCondition.java`），v0.1 的 `key` 字段为错误推导，已在 v0.2 修正。

## 已知边界

- `children` 模式的 supOS 父节点需要数字节点 `id`（来自 browse/tree 返回的 `id` 字段），路径别名不能当父级查询。
- UMH 的 Kafka advertised 地址是 `127.0.0.1:9092`，插件需与 umh-core 同主机运行。
- UMH `_xxx_v1` 契约受 Schema Registry 校验，写入不合规 payload 会被下游拒绝；写 `_raw` 无约束。

## 开发

```sh
pnpm install        # harness 依赖为 optional peer，由 dsh 宿主提供
pnpm run build      # 输出 lib/
pnpm test           # node:test + tsx，纯函数与工具定义层全覆盖
```

本地类型检查使用 `src/shims.d.ts` 模拟 `@deepseek-ai/*` API；在真实 dsh checkout 内联调时以宿主模块为准。

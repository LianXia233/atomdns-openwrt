# AtomDNS for OpenWrt v1.0.3

本版本聚焦 DNS 接管可靠性与打包/配置脚本加固；上游 AtomDNS 仍由 CI 自动解析最新正式版，并按其 Release 提供的配置包 digest 校验。

## 资产

每个包架构 1 个通用 apk，共 3 个，文件名 `atomdns-1.0.3-r1-<arch>.apk`：

| `<arch>` | 适用平台 |
| --- | --- |
| `x86_64` | x86/64 软路由、虚拟机、NAS |
| `aarch64_cortex-a53` | mediatek/filogic、qualcommax 等 |
| `aarch64_generic` | rockchip/armv8、armsr/armv8 等通用 arm64 |

统一用 OpenWrt 25.12 SDK 打包（apk-tools 3.x），兼容 `openwrt-25.12`、`openwrt-snapshot`、`immortalwrt-25.12`。

- 每个 apk 均为单包（程序 + 默认配置 + procd 服务 + LuCI 页面 + 接管脚本）
- `SHA256SUMS` — 全部 apk 的校验和
- `atomdns-openwrt-1.0.3-<arch>.tar.gz` — 打包用源包（每架构一份）
- `SOURCE_SHA256SUMS` — 全部源包的校验和，可作 `PKG_HASH` 传入

## 本次改动

- **DNS 接管与回滚**：接管意图改放 `/tmp` 并在 postinst 清理旧标记，避免重启后拿着旧意愿抢先修复；`nft` 规则改为 `nft -f -` 原子替换并提供逐条回退；dnsmasq 已是目标配置时不再重启，提交失败时连同快照回滚。
- **保活与恢复**：`repair` 单次探测端口不再阻塞 12 秒，连续 3 次异常自动还原并停止接管；`recover` 使用通配匹配 `rc.d` 链接，不写死 `S99`。
- **配置脚本加固**：`configctl` 增加端口/代理地址严格校验、缺失 key 回滚、WebUI 状态与 YAML 同步失败联合回滚、幂等日志路径去重；`patch-config.py` 独立检测腾讯 DoH/DoT 注入且幂等；`update-rules.py` 限制 http/https 并校验重定向目标。
- **LuCI 与构建**：修复含注释的 `listen` 解析与时间格式兼容，WebUI URL 固定 `http://`；构建脚本正确执行 `RULES_STRICT=1`；CI 输入经 env 传递并严格校验，移除冲突的按架构校验和 artifact。
- **自检**：仓库结构检查补充脚本语法与 `recover` rc.d 断言。

## 构成

- 程序：上游 AtomDNS 最新正式版源码（构建时自动解析）
- 工具链：rustup 官方 Rust + musl target + cargo-zigbuild（静态 musl）
- 打包：OpenWrt 25.12 apk SDK，**不编译 Rust**
- 版本号：程序与 WebUI 清单均注入 `v1.0.3`，apk 修订号 `r1`

## 安装与升级

```sh
# 先查设备包架构：grep -m1 DISTRIB_ARCH /etc/openwrt_release
scp atomdns-1.0.3-r1-aarch64_cortex-a53.apk root@<router>:/tmp/
ssh root@<router>
apk add --allow-untrusted /tmp/atomdns-1.0.3-r1-aarch64_cortex-a53.apk
```

`/etc/atomdns/` 在 apk 保护路径内，升级会保留原有配置，新默认值写成 `*.apk-new`。安装后：DNS 监听 `5335`（UDP/TCP），WebUI `http://<router>:9099/`，LuCI 入口「服务 → AtomDNS 智能 DNS」。

## 注意

- 若此前装过旧版并重启过，`/etc/atomdns/takeover.wanted` 残留会由 postinst 自动清理；升级后请在 LuCI 中按需重新点「立即接管」。
- 默认 RealIP；没有 FakeIP 上游时不要切回 fakeip。
- WebUI/API 默认无认证，9099 仅限内网。
- 5353 常被 avahi 占用，因此默认使用 5335。

完整说明见仓库 [README](https://github.com/LianXia233/atomdns-openwrt#readme)。

# AtomDNS for OpenWrt v1.0.2

本次发布由 CI 自动解析上游 AtomDNS 最新正式版并构建；上游版本、提交哈希与配置包校验和均在构建时从 GitHub API 读取，不写入仓库代码。

## 资产

每个包架构 1 个通用 apk，共 3 个，文件名 `atomdns-1.0.2-r1-<arch>.apk`：

| `<arch>` | 适用平台 |
| --- | --- |
| `x86_64` | x86/64 软路由、虚拟机、NAS |
| `aarch64_cortex-a53` | mediatek/filogic、qualcommax 等 |
| `aarch64_generic` | rockchip/armv8、armsr/armv8 等通用 arm64 |

统一用 OpenWrt 25.12 SDK 打包（apk-tools 3.x），兼容 `openwrt-25.12`、`openwrt-snapshot`、`immortalwrt-25.12`。

- 每个 apk 均为单包（程序 + 默认配置 + procd 服务 + LuCI 页面 + 接管脚本）
- `SHA256SUMS` — 全部 apk 的校验和
- `atomdns-openwrt-1.0.2-<arch>.tar.gz` — 打包用源包（每架构一份）
- `SOURCE_SHA256SUMS` — 全部源包的校验和，可作 `PKG_HASH` 传入

## 构成

- 程序：上游 AtomDNS 最新正式版源码（构建时自动解析）
- 工具链：rustup 官方 Rust + musl target + cargo-zigbuild（静态 musl）
- 打包：OpenWrt 25.12 apk SDK，**不编译 Rust**
- 版本号：程序与 WebUI 清单均注入 `v1.0.2`，apk 修订号 `r1`

## 安装与升级

```sh
# 先查设备包架构：grep -m1 DISTRIB_ARCH /etc/openwrt_release
scp atomdns-1.0.2-r1-aarch64_cortex-a53.apk root@<router>:/tmp/
ssh root@<router>
apk add --allow-untrusted /tmp/atomdns-1.0.2-r1-aarch64_cortex-a53.apk
```

`/etc/atomdns/` 在 apk 保护路径内，升级会保留原有配置，新默认值写成 `*.apk-new`。安装后：DNS 监听 `5335`（UDP/TCP），WebUI `http://<router>:9099/`，LuCI 入口「服务 → AtomDNS 智能 DNS」。

## 注意

- 默认 RealIP；没有 FakeIP 上游时不要切回 fakeip。
- WebUI/API 默认无认证，9099 仅限内网。
- 5353 常被 avahi 占用，因此默认使用 5335。

完整说明见仓库 [README](https://github.com/LianXia233/atomdns-openwrt#readme)。

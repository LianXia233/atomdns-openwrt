# AtomDNS for OpenWrt <version>

> CI 在没有 `docs/release-<tag>.md` 时会退回使用本文件；发布新版本前请复制成
> `docs/release-vX.Y.Z.md` 并填写实际内容（架构覆盖、sha256 由 CI 写进资产表）。

## 这个版本

单 apk（程序 + 默认配置 + procd 服务 + LuCI 页面 + 接管脚本 + 许可证）。
按「包架构 × 发行线」共 9 个 apk，命名 `atomdns-<version>-r<release>-<arch>-<distro>.apk`。

## 变更

### 打包与目录

- `files/` 改为按设备安装路径镜像（`files/etc/init.d/atomdns`、`files/usr/bin/atomdns-dnsctl` 等）；
  LuCI 插件保持标准 `luci-app-atomdns/{htdocs,root}` 仓库路径（`luci-app-atomdns/htdocs/…`、
  `luci-app-atomdns/root/usr/share/luci/menu.d/luci-app-atomdns.json`、`…/rpcd/acl.d/luci-app-atomdns.json`），
  打包时与主程序同打入单 apk。
- `LICENSE` 随源包进 SDK，并安装到设备 `/usr/share/licenses/atomdns/GPL-3.0`；
  `PKG_LICENSE_FILES` 补齐，apk 元数据带 `license` 字段。
- `PKG_VERSION` / `PKG_RELEASE` / `PKG_HASH.<arch>` 均改为可命令行覆盖；
  CI 显式传入版本号（此前只传 hash，打新 tag 会因源包名不一致而失败）。
- 平台矩阵移到 `.github/matrix.json`；`atomdns-recover` 的 `protected_paths.d` 清单不变。

### 行为修复

- LuCI 不再把 `watchdog` 实例误当成 AtomDNS 主进程（此前服务停了仍可能显示"运行中"，
  且内存/线程/时长取的是 shell 进程的数值）。
- 接管失败（进程未起 / 端口未监听 / nft 建规则失败）时自动还原 dnsmasq；
  保活自检连续 3 次发现端口不通也会还原并撤掉接管意图。修复"重启后 dnsmasq 指向
  无人监听端口 → 全网 DNS 黑洞"的场景。
- `atomdns-configctl set-port` 只改写第一条 `listen`，不再连带改掉配置里其它监听端口；
  改写不成功会明确报错并回滚。
- LuCI 高级设置只下发变化项；端口留空不再触发 `bad port`；无变化时不重启服务。
- 子命令改名以消除歧义（旧名仍可用，会打印提示）：
  `atomdns-dnsctl set-client-mode relay|direct`、`atomdns-configctl set-dns-mode realip|fakeip`。
- LuCI 页面改为状态 5s / 日志与 schema 30s 双频轮询；程序版本按 30s 刷新。
- 应用日志文件不再写死 `/tmp/mosdns.log`，改为从 `sub_config/settings.yaml` 发现。

### 构建脚本

- `build-bundle.sh` 增加 ELF 架构校验（`e_machine` / `ELF class` / 无 `PT_INTERP`），
  防止 amd64 二进制被打成 aarch64 包；`dns_mode` 默认值改写失败会中断构建
  （此前是 `grep | head`，管道返回码被吞掉）。
- 两个构建脚本都支持 `SOURCE_DATE_EPOCH`（规则时间戳也走它），源包可真正复现；
  `patch-config.py` 的 `concurrent` 改成正则替换 + 断言（此前定长切片会把 `12` 变成 `42`）。
- `update-rules.py` 增加响应体积上限、可选域名白名单（`RULES_ALLOW_HOSTS`）与 CI 步骤摘要。

### CI

- `lint` job（shellcheck / py_compile / node --check / JSON / 结构自检）；
  runner 迁到 `ubuntu-24.04`；SDK 下载校验 `sha256sums`；
  作业级 `permissions` 收敛、`concurrency`、`timeout-minutes`、cargo 缓存；
  修复 release 步骤在 `dist/` 目录下构造资产数组导致 glob 失效、Release 缺源包的问题。

## 安装

```sh
apk add --allow-untrusted /tmp/atomdns-<version>-r<release>-<arch>-<distro>.apk
```

从 r3 直接升级即可，不需要额外装别的包（LuCI 页面仍在同一 apk 内）。

## 已知限制

- 只打 `x86_64` / `aarch64_cortex-a53` / `aarch64_generic` 三个包架构；
  `aarch64_cortex-a72` / `_a76` 的矩阵项已在 `.github/matrix.json` 里备好（`enabled: false`）。
- 只产出 apk，24.10 及更早（opkg）不适用；mips / armv7 未覆盖。
- AtomDNS WebUI/API（9099）本身无认证，只应暴露在内网。

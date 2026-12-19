# AtomDNS for OpenWrt (apk / apk-tools 3, OpenWrt main & ImmortalWrt SNAPSHOT)
#
# 本包不编译 Rust：CI 用官方 rustup 工具链（aarch64/x86_64-unknown-linux-musl +
# cargo-zigbuild）编出静态二进制，OpenWrt SDK 只负责把「二进制 + 默认配置 +
# 运行时脚本 + LuCI 页面 + 许可证」打成一个 apk。
#
# 单包策略（有意为之，不拆独立 apk）：目标用户是路由器上手工安装的用户，
# 一个 apk 装完即可用。仓库里 files/ 按设备安装路径镜像，LuCI 前端独立放在
# luci-app-atomdns/{htdocs,root} 下，保持标准 OpenWrt LuCI 插件目录结构。
#
# 源包（atomdns-openwrt-<version>-<arch>.tar.gz）有两种获取方式：
#   1) 克隆本仓库后本地生成（推荐，见 README「本地构建」）：
#        ARCH=x86_64 VERSION=1.0.3 ./build-bundle.sh atomdns-linux-amd64-musl.tar.gz config_rust.zip dist
#   2) 从本仓库 Release 下载 CI 已构建好的同名源包（每个架构一个，见 SOURCE_SHA256SUMS）。
#
# 用法（详见 README.md）：
#   cp dist/atomdns-openwrt-1.0.3-aarch64_cortex-a53.tar.gz <sdk>/dl/
#   mkdir -p <sdk>/package/atomdns && cp Makefile <sdk>/package/atomdns/Makefile
#   cd <sdk> && make defconfig
#   make PKG_VERSION=1.0.3 package/atomdns/compile V=s
# 架构默认由 SDK 的 ARCH_PACKAGES 推导；必要时显式传 ATOMDNS_ARCH / PKG_HASH。

include $(TOPDIR)/rules.mk

PKG_NAME:=atomdns
# 版本的唯一事实来源是 git tag；这里用 ?= 以便 CI / 命令行覆盖
# （CI 必须传 PKG_VERSION，否则源包名、Build 目录与 apk 版本都会跟 tag 脱钩）。
PKG_VERSION?=1.0.3
# 只改打包脚本/LuCI/配置默认值时递增 PKG_RELEASE，不改 PKG_VERSION。
PKG_RELEASE?=1

PKG_LICENSE:=GPL-3.0-only
# 源包里带 LICENSE（build-bundle.sh 注入），构建系统会校验该文件存在；
# 安装时装到 /usr/share/licenses/<pkg>/，GPL-3.0 随二进制分发要求。
PKG_LICENSE_FILES:=LICENSE
# 打包维护者（社区惯例是 Name <email>；本项目无公开邮箱，保留主页 URL）。
# AtomDNS 程序本体的版权归上游 jasonxtt/atomdns，见 Package/atomdns/description。
PKG_MAINTAINER:=LianXia233 <https://github.com/LianXia233>

# 目标包架构后缀，也是 apk 的 arch（x86_64 / aarch64_cortex-a53 / aarch64_generic /
# aarch64_cortex-a72 / aarch64_cortex-a76）。CI 用命令行覆盖：
#   make ATOMDNS_ARCH=<arch> PKG_VERSION=<x.y.z> PKG_HASH=<该源包的 sha256> package/atomdns/compile
#
# 在 OpenWrt SDK 里直接采用 rules.mk 给出的 ARCH_PACKAGES（mediatek/filogic
# 得到 aarch64_cortex-a53，x86/64 得到 x86_64），不再写死一个发布矩阵里
# 不存在的默认值：旧默认值 aarch64 会让 PKG_SOURCE 拼出
# atomdns-openwrt-<ver>-aarch64.tar.gz，而 Release 根本没有这份资产（Issue #1 的 404）。
# 裸环境（没有 ARCH_PACKAGES）回退到覆盖路由器最多的 aarch64_cortex-a53。
# 架构名单的唯一完整列表见 .github/matrix.json；任何环境都可用 ATOMDNS_ARCH= 覆盖。
ATOMDNS_ARCH_AUTO:=$(strip $(ARCH_PACKAGES))
ifeq ($(ATOMDNS_ARCH_AUTO),)
  ATOMDNS_ARCH_AUTO:=aarch64_cortex-a53
endif
ATOMDNS_ARCH?=$(ATOMDNS_ARCH_AUTO)
$(info atomdns: 源包架构 = $(ATOMDNS_ARCH)（如需覆盖：make ATOMDNS_ARCH=<arch> ...）)
# 把合法字符删干净，剩下的就是有问题的字符（tr -c 会把合法字符也原样输出，不能用）
ATOMDNS_ARCH_BAD:=$(shell printf '%s' '$(ATOMDNS_ARCH)' | tr -d 'A-Za-z0-9_+-')
ifneq ($(ATOMDNS_ARCH_BAD),)
  $(error ATOMDNS_ARCH '$(ATOMDNS_ARCH)' 非法：只允许字母、数字、下划线、加号、连字符)
endif

# 源包名先定下来，后面查 SOURCE_SHA256SUMS 时要按它匹配。
PKG_SOURCE:=atomdns-openwrt-$(PKG_VERSION)-$(ATOMDNS_ARCH).tar.gz
PKG_SOURCE_URL:=https://github.com/LianXia233/atomdns-openwrt/releases/download/v$(PKG_VERSION)
# dl/ 里没有该源包时会从 PKG_SOURCE_URL 下载；Release 未挂源包时请先本地生成。
PKG_BUILD_DIR:=$(BUILD_DIR)/atomdns-openwrt-$(PKG_VERSION)-$(ATOMDNS_ARCH)

# 预编译源包：由 build-bundle.sh 生成并随 Release 发布（每个架构一份）。
# 下面这张表放各架构源包的 sha256（build-bundle.sh 会打印，Release 的
# SOURCE_SHA256SUMS 里也列全）。留空时按下面顺序兜底：
#   1) 若 <sdk>/dl/SOURCE_SHA256SUMS（或仓库根目录同名文件）里有本源包的行，
#      自动取该行哈希，下载完整性校验照常生效；
#   2) 都拿不到才退化 skip，并打印提示（仅适合源包已在 dl/ 里的离线场景）。
PKG_HASH.x86_64:=
PKG_HASH.aarch64:=
PKG_HASH.aarch64_generic:=
PKG_HASH.aarch64_cortex-a53:=
PKG_HASH.aarch64_cortex-a72:=
PKG_HASH.aarch64_cortex-a76:=
PKG_HASH?=$(PKG_HASH.$(ATOMDNS_ARCH))
ifeq ($(strip $(PKG_HASH)),)
  ATOMDNS_SUMS:=$(firstword $(wildcard $(TOPDIR)/dl/SOURCE_SHA256SUMS SOURCE_SHA256SUMS))
  ifneq ($(ATOMDNS_SUMS),)
    PKG_HASH:=$(strip $(shell awk '$$2 == "$(PKG_SOURCE)" && length($$1) == 64 && $$1 ~ /^[0-9a-fA-F]+$$/ { print $$1; exit }' "$(ATOMDNS_SUMS)"))
  endif
endif
ifeq ($(strip $(PKG_HASH)),)
  $(info atomdns: 注意 —— 未提供 $(ATOMDNS_ARCH) 源包哈希，PKG_HASH 退化为 skip（不做下载校验）)
  $(info atomdns:         把 Release 的 SOURCE_SHA256SUMS 放进 <sdk>/dl/ 即可自动启用校验)
  PKG_HASH:=skip
endif

include $(INCLUDE_DIR)/package.mk

define Package/atomdns
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=MosDNS-compatible DNS splitter and cache (Rust, static)
  URL:=https://github.com/jasonxtt/atomdns
  # DoH / DoT 上游与在线规则下载要走系统根证书（程序用 rustls-native-certs）。
  DEPENDS:=+ca-bundle
endef

define Package/atomdns/description
  AtomDNS is a pure-Rust reimplementation of MosDNS with a WebUI, dedicated
  routing groups, route learning, online rule subscriptions and query audit.
  The program itself is upstream work by jasonxtt/atomdns (GPL-3.0); this
  package only repackages the upstream static musl binary together with a
  ready-to-run configuration rooted at /etc/atomdns, the procd init scripts
  and the LuCI overview page (Services -> AtomDNS, JavaScript view).
  Starting the service takes over DNS for the LAN (LAN :53 -> dnsmasq ->
  AtomDNS); stopping it restores the original dnsmasq settings and removes
  the takeover rules. The AtomDNS WebUI itself listens on port 9099.
endef

# 没有编译步骤：源包里已经是最终产物。
define Build/Compile
endef

define Package/atomdns/install
	$(INSTALL_DIR) $(1)/usr/bin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/atomdns $(1)/usr/bin/atomdns
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/usr/bin/atomdns-dnsctl $(1)/usr/bin/
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/usr/bin/atomdns-configctl $(1)/usr/bin/
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/etc/init.d/atomdns $(1)/etc/init.d/
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/files/etc/init.d/atomdns-recover $(1)/etc/init.d/
	# apk 升级时保留用户对 /etc/atomdns 的修改（新默认值落成 *.apk-new）
	$(INSTALL_DIR) $(1)/etc/apk/protected_paths.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/files/etc/apk/protected_paths.d/atomdns.list \
		$(1)/etc/apk/protected_paths.d/
	$(INSTALL_DIR) $(1)/etc/atomdns
	$(CP) $(PKG_BUILD_DIR)/config/. $(1)/etc/atomdns/
	$(INSTALL_DIR) $(1)/etc/atomdns/cache $(1)/etc/atomdns/gen
	# LuCI 前端与主程序同一个包（不拆独立 apk，但仓库内保持 luci-app-atomdns/ 标准结构）。
	$(INSTALL_DIR) $(1)/www
	$(CP) $(PKG_BUILD_DIR)/luci-app-atomdns/htdocs/. $(1)/www/
	$(INSTALL_DIR) $(1)/usr/share/luci
	$(CP) $(PKG_BUILD_DIR)/luci-app-atomdns/root/usr/share/luci/. $(1)/usr/share/luci/
	$(INSTALL_DIR) $(1)/usr/share/rpcd
	$(CP) $(PKG_BUILD_DIR)/luci-app-atomdns/root/usr/share/rpcd/. $(1)/usr/share/rpcd/
	# GPL-3.0：随包分发许可证文本（apk 惯例目录，便于 apk info --license 之外溯源）
	$(INSTALL_DIR) $(1)/usr/share/licenses/atomdns
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/LICENSE $(1)/usr/share/licenses/atomdns/GPL-3.0
endef

define Package/atomdns/conffiles
/etc/atomdns/config_custom.yaml
/etc/atomdns/sub_config/settings.yaml
/etc/atomdns/sub_config/flags.yaml
endef

define Package/atomdns/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
# 旧版的接管意图标记放在持久化的 /etc/atomdns 下（重启后可能残留）；现已改放 /tmp。
rm -f /etc/atomdns/takeover.wanted
/etc/init.d/atomdns-recover enable
/etc/init.d/atomdns enable
/etc/init.d/atomdns restart
# 新装的 menu.d / acl.d 需要清缓存并让 rpcd 重新加载 ACL
rm -rf /tmp/luci-modulecache /tmp/luci-indexcache*
killall -q -HUP rpcd 2>/dev/null
echo "atomdns: 已启动并接管 DNS（LAN -> dnsmasq -> AtomDNS），WebUI http://<router>:9099/"
echo "atomdns: LuCI 页面在「服务 → AtomDNS」，高级设置里可改端口/模式/SOCKS 或取消接管"
echo "atomdns: 停止服务会自动恢复原 dnsmasq 配置"
exit 0
endef

define Package/atomdns/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
# 卸载前先还原 DNS，再关服务、关自启（顺序不能反：stop 会调用 restore）
/usr/bin/atomdns-dnsctl restore >/dev/null 2>&1
/etc/init.d/atomdns stop
/etc/init.d/atomdns disable
/etc/init.d/atomdns-recover disable
# 与本包 postinst 对称：menu.d / acl.d 被删掉后要让 LuCI 忘掉缓存
rm -rf /tmp/luci-modulecache /tmp/luci-indexcache*
killall -q -HUP rpcd 2>/dev/null
exit 0
endef

$(eval $(call BuildPackage,atomdns))

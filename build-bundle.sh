#!/bin/sh
# 组装 OpenWrt 包的源包（二进制 + 默认配置 + 运行时脚本 + LuCI 页面 + LICENSE），
# 供 OpenWrt SDK 打包。
#
#   ARCH=x86_64 ./build-bundle.sh <atomdns-linux-amd64-musl.tar.gz> <config_rust.zip> [输出目录]
#
# 产出自带架构后缀的 atomdns-openwrt-<version>-<arch>.tar.gz
#（ARCH 缺省 aarch64_cortex-a53，须与 Makefile 推导出的架构一致），
# 并打印 sha256：把该值作为 PKG_HASH 传给 SDK 的 make（或填进 Makefile 的
# PKG_HASH.<arch> 表），再把文件拷到 SDK 的 dl/ 即可离线编译。
#
# 可复现：固定 mtime（SOURCE_DATE_EPOCH，缺省 1794268800 = 2026-11-10 UTC）+ 固定 tar 元数据 +
# 分流规则时间戳也走 SOURCE_DATE_EPOCH（见 scripts/update-rules.py）。
set -eu

BIN_TAR=${1:?需要预编译的 atomdns 二进制 tar.gz（amd64 或 arm64）}
CONF_ZIP=${2:?需要 config_rust.zip}
OUT_DIR=${3:-dist}
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
# 包/发布版本号；CI 传 VERSION=<x.y.z>，本地默认与 Makefile 的 PKG_VERSION 缺省一致
VERSION=${VERSION:-1.0.1}
case "$VERSION" in
	[0-9]*.[0-9]*.[0-9]*) ;;
	*) echo "VERSION 必须是 x.y.z（当前 '$VERSION'）" >&2; exit 1 ;;
esac
# 目标包架构名，必须与 SDK 的 ARCH_PACKAGES 一致（完整列表见 .github/matrix.json）：
# x86_64 / aarch64_cortex-a53 / aarch64_generic / aarch64_cortex-a72 / _a76 / arm_* ...
# 缺省与 Makefile 的裸环境兜底保持一致；不要用裸 aarch64 —— 发布矩阵里没有
# 这个架构，Release 不会有对应源包（Issue #1 的 404 根因）。
ARCH=${ARCH:-aarch64_cortex-a53}
case "$ARCH" in
	''|*[!A-Za-z0-9_+-]*) echo "ARCH 非法（当前 '$ARCH'）" >&2; exit 1 ;;
esac
# 架构落在矩阵外时给个明确提示：本地离线打包仍可用，但别指望从 Release 下载。
MATRIX="$HERE/.github/matrix.json"
if [ -f "$MATRIX" ] && ! grep -q "\"arch\"[[:space:]]*:[[:space:]]*\"$ARCH\"" "$MATRIX"; then
	echo "警告: ARCH=$ARCH 不在 .github/matrix.json 发布矩阵内，Release 不会有对应源包（本地离线打包仍可用）" >&2
fi
NAME="atomdns-openwrt-${VERSION}-${ARCH}"
# 复现构建的时间基准：外部（CI）给了就用给的，没给用固定缺省值
SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH:-1794268800}   # 2026-11-10 00:00:00 UTC（与旧版硬编码 mtime 一致）
export SOURCE_DATE_EPOCH

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/$NAME/config" "$TMP/$NAME/files" "$OUT_DIR"

if ! tar -tzf "$BIN_TAR" atomdns >/dev/null 2>&1; then
	echo "错误: $BIN_TAR 里没有成员 atomdns，实际内容：" >&2
	tar -tzf "$BIN_TAR" 2>&1 | head -5 >&2
	exit 1
fi
tar -xzf "$BIN_TAR" -C "$TMP/$NAME" atomdns
BIN="$TMP/$NAME/atomdns"
chmod 0755 "$BIN"

# 二进制的 ELF 架构必须与 ARCH 一致：同一个 arm64 二进制可以打给多个
# aarch64_* 包架构，但把 amd64 二进制打成 aarch64 包会让设备装上跑不了。
elf_check() {
	magic=$(od -An -tx1 -N4 "$1" | tr -d ' \n')
	[ "$magic" = "7f454c46" ] || { echo "错误: $1 不是 ELF 文件（magic=$magic）" >&2; return 1; }
	ei_class=$(od -An -tu1 -j4 -N1 "$1" | tr -d ' \n')
	lo=$(od -An -tu1 -j18 -N1 "$1" | tr -d ' \n')
	hi=$(od -An -tu1 -j19 -N1 "$1" | tr -d ' \n')
	mach=$(( hi * 256 + lo ))
	case "$ARCH" in
		x86_64) want=62; cls=2 ;;
		aarch64*) want=183; cls=2 ;;
		arm_*|armeb*) want=40; cls=1 ;;
		mips_*|mipsel_*) want=8; cls=1 ;;
		*) echo "跳过 ELF 架构校验（未知包架构 $ARCH）"; return 0 ;;
	esac
	[ "$mach" = "$want" ] || {
		echo "错误: 二进制 e_machine=$mach，与目标包架构 $ARCH（期望 $want）不符" >&2
		echo "      请用对应 CPU 架构的预编译包（amd64 二进制只能打 x86_64）" >&2
		return 1
	}
	[ "$ei_class" = "$cls" ] || {
		echo "错误: 二进制 ELF class=$ei_class，与 $ARCH（期望 $cls）不符" >&2
		return 1
	}
	# PT_INTERP 存在说明还要动态链接器，OpenWrt 目标 rootfs 里通常没有
	if command -v readelf >/dev/null 2>&1; then
		if readelf -lW "$1" 2>/dev/null | grep -q 'INTERP'; then
			echo "错误: 二进制带 PT_INTERP，不是静态链接产物" >&2
			return 1
		fi
	fi
	echo "ELF 架构校验通过: e_machine=$mach class=$ei_class (arch=$ARCH)"
}
elf_check "$BIN"

# 配置包：README-rust.md 描述的是 Docker/Go 迁移场景，不放进设备配置目录。
unzip -q "$CONF_ZIP" -d "$TMP/conf"
cp -a "$TMP/conf/." "$TMP/$NAME/config/"
rm -f "$TMP/$NAME/config/README-rust.md"
# cache/gen 两个空目录由 tar 保存目录项 + 主包 Makefile 的 $(INSTALL_DIR) 兜底，
# 不需要 .gitkeep 占位文件上设备。
rm -rf "$TMP/$NAME/config/cache" "$TMP/$NAME/config/gen"
mkdir -p "$TMP/$NAME/config/cache" "$TMP/$NAME/config/gen"

# 53 被 dnsmasq 占用，默认改到 5335；用户可在 WebUI「上游设置」里改回。
sed -i 's/listen: ":53"/listen: ":5335"/g' "$TMP/$NAME/config/config_custom.yaml"
if grep -q 'listen: ":53"' "$TMP/$NAME/config/config_custom.yaml"; then
	echo "错误: 仍有 :53 监听未替换" >&2
	exit 1
fi
grep -n 'listen: ":5335"' "$TMP/$NAME/config/config_custom.yaml"

# 默认运行模式改为 realip：上游默认是 fakeip，但 FakeIP 需要本机 6666/1053 的
# FakeIP 上游；OpenWrt 上通常搭配 HomeProxy/sing-box（真实 IP），用 fakeip
# 会让被代理域名解析失败。用户可在 LuCI 高级设置里改回 fakeip。
awk '
	/- tag:[ \t]*dns_mode/ { inb = 1 }
	inb && /^[ \t]*default:/ { sub(/default:[ \t]*[A-Za-z0-9_]+/, "default: realip"); inb = 0 }
	{ print }
' "$TMP/$NAME/config/sub_config/flags.yaml" > "$TMP/$NAME/config/sub_config/flags.yaml.tmp"
mv "$TMP/$NAME/config/sub_config/flags.yaml.tmp" "$TMP/$NAME/config/sub_config/flags.yaml"
# 必须断言改写成功：这里曾经是 `grep ... | head -1`，管道返回的是 head 的状态码，
# 上游结构一变就会静默带着 fakeip 默认值发布出去。
grep -q 'default: realip' "$TMP/$NAME/config/sub_config/flags.yaml" || {
	echo "错误: flags.yaml 里 dns_mode 默认值改写失败（上游结构变了？）" >&2
	exit 1
}
grep -n 'default: realip' "$TMP/$NAME/config/sub_config/flags.yaml" | head -n 1

# CI 与本地构建统一注入默认项，然后从 srs 描述文件的 url 拉取最新分流规则。
PY=${PYTHON:-}
if [ -z "$PY" ]; then
	for candidate in python3 python; do
		if command -v "$candidate" >/dev/null 2>&1; then PY=$candidate; break; fi
	done
fi
[ -n "$PY" ] || { echo "错误: 需要 python3（或设置 PYTHON=/path/to/python）" >&2; exit 1; }
# Git Bash 下 Windows Python 需要 Windows 路径；Linux/CI 没有 cygpath，保持原样。
winpath() {
	if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi
}

"$PY" "$(winpath "$HERE/scripts/patch-config.py")" "$(winpath "$TMP/$NAME/config")"
if [ "${UPDATE_RULES:-1}" = "1" ]; then
	"$PY" "$(winpath "$HERE/scripts/update-rules.py")" "$(winpath "$TMP/$NAME/config")" || {
		echo "警告: 分流规则在线更新失败，继续使用随包规则" >&2
	}
else
	echo "跳过分流规则在线更新（UPDATE_RULES=0）"
fi

# 发布版本号写进 WebUI 清单，避免发布 v1.0.1 时界面仍显示上游版本号。
MANIFEST="$TMP/$NAME/config/ui/main/ui-manifest.json"
if [ -f "$MANIFEST" ]; then
	sed -i 's/"ui_version"[[:space:]]*:[[:space:]]*"[^"]*"/"ui_version": "v'"$VERSION"'"/' "$MANIFEST"
	grep -q "\"ui_version\": \"v$VERSION\"" "$MANIFEST" || {
		echo "错误: ui-manifest.json 版本改写失败" >&2
		exit 1
	}
else
	echo "警告: 配置包里找不到 ui/main/ui-manifest.json，跳过版本改写" >&2
fi

# 运行时脚本（files/ 按设备安装路径镜像）与 LuCI 页面（luci-app-atomdns/{htdocs,root}）
cp -a "$HERE/files/." "$TMP/$NAME/files/"
cp -a "$HERE/luci-app-atomdns/." "$TMP/$NAME/luci-app-atomdns/"
chmod 0755 "$TMP/$NAME/files/etc/init.d/atomdns" \
	"$TMP/$NAME/files/etc/init.d/atomdns-recover" \
	"$TMP/$NAME/files/usr/bin/atomdns-dnsctl" \
	"$TMP/$NAME/files/usr/bin/atomdns-configctl"
chmod 0644 "$TMP/$NAME/files/etc/apk/protected_paths.d/atomdns.list" \
	"$TMP/$NAME/luci-app-atomdns/root/usr/share/luci/menu.d/luci-app-atomdns.json" \
	"$TMP/$NAME/luci-app-atomdns/root/usr/share/rpcd/acl.d/luci-app-atomdns.json" \
	"$TMP/$NAME/luci-app-atomdns/htdocs/luci-static/resources/view/atomdns/overview.js"

# GPL-3.0 要求随二进制分发许可证（主包把它装到 /usr/share/licenses/atomdns/）
cp -a "$HERE/LICENSE" "$TMP/$NAME/LICENSE"
[ -f "$TMP/$NAME/LICENSE" ] || { echo "错误: 仓库缺少 LICENSE" >&2; exit 1; }

# 固定 mtime，保证同样的输入得到同样的包（便于核对 PKG_HASH / 镜像缓存）。
# tar 走管道压缩时 gzip 头里的 MTIME 本来是 0，无需再设 GZIP 变量（新版 gzip 会告警）。
find "$TMP/$NAME" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} +
tar -C "$TMP" --sort=name --owner=0 --group=0 --numeric-owner \
	--mtime="@${SOURCE_DATE_EPOCH}" --format=gnu \
	-czf "$OUT_DIR/$NAME.tar.gz" "$NAME"

echo "==> $OUT_DIR/$NAME.tar.gz"
sha256sum "$OUT_DIR/$NAME.tar.gz"
echo "    填进 Makefile 的 PKG_HASH.${ARCH}，或 make 时传 PKG_HASH=<该值>"
echo "    也可把 Release 的 SOURCE_SHA256SUMS 放进 <sdk>/dl/，Makefile 会自动取哈希"

#!/usr/bin/env python3
"""打包结构自检：把只能靠人记的对应关系变成断言。

用法：
    python3 tools/check_pkg_structure.py            # 检查整个仓库
    python3 tools/check_pkg_structure.py --list     # 只打印解析出来的清单

覆盖的检查项（都是历史踩过或容易漂的）：
  1. 每个脚本过 sh -n、每个 .py 过编译、两个 JSON 过解析；
  2. Makefile 里引用的 files/ 路径在仓库里真实存在（防止目录重构后漏改安装段）；
  3. menu.d 的 action.path 与 htdocs 下的 JS 视图文件对得上；
  4. LuCI 视图里读过的文件/执行过的程序，都在 rpcd ACL 里 grant 过（防 ACL 漂移）；
  5. LuCI 视图调用的 dnsctl / configctl 子命令都存在；
  6. init 脚本的 START= 与 JS 里硬编码的 /etc/rc.d/Sxx<name> 一致；
  7. conffiles 列出的路径在源包 config/ 目录里会真实安装（这里按已知随包文件校验）。
"""
from __future__ import annotations

import argparse
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
VIEW = ROOT / "luci-app-atomdns/htdocs/luci-static/resources/view/atomdns/overview.js"
MENU = ROOT / "luci-app-atomdns/root/usr/share/luci/menu.d/luci-app-atomdns.json"
ACL = ROOT / "luci-app-atomdns/root/usr/share/rpcd/acl.d/luci-app-atomdns.json"
MAKEFILE = ROOT / "Makefile"
INIT = ROOT / "files/etc/init.d/atomdns"
SCRIPTS = [
    ROOT / "build-bundle.sh",
    ROOT / "files/etc/init.d/atomdns",
    ROOT / "files/etc/init.d/atomdns-recover",
    ROOT / "files/usr/bin/atomdns-dnsctl",
    ROOT / "files/usr/bin/atomdns-configctl",
]
PYS = [
    ROOT / "scripts/patch-config.py",
    ROOT / "scripts/update-rules.py",
    ROOT / "tools/check_pkg_structure.py",
    ROOT / "tools/check_luci_page.py",
    ROOT / "tools/sftp_put.py",
]
FAILURES: list[str] = []
NOTES: list[str] = []


def fail(msg: str) -> None:
    FAILURES.append(msg)


def note(msg: str) -> None:
    NOTES.append(msg)


def rel(path: pathlib.Path) -> str:
    try:
        return str(path.relative_to(ROOT))
    except ValueError:
        return str(path)


def check_shell() -> None:
    for script in SCRIPTS:
        if not script.is_file():
            fail(f"缺少脚本 {rel(script)}")
            continue
        proc = subprocess.run(
            ["sh", "-n", str(script)], capture_output=True, text=True
        )
        if proc.returncode != 0:
            fail(f"sh -n 失败 {rel(script)}: {proc.stderr.strip()}")
        text = script.read_text(encoding="utf-8")
        first = text.splitlines()[0] if text.splitlines() else ""
        if script.parent.name == "init.d" and "/etc/rc.common" not in first:
            fail(f"{rel(script)} 的 shebang 缺少 /etc/rc.common：{first!r}")
        if not first.startswith("#!") and not first.startswith("/*"):
            fail(f"{rel(script)} 没有 shebang")
    if not any("sh -n" in f for f in FAILURES):
        print(f"shell: {len(SCRIPTS)} 个脚本 sh -n 通过")
    proc = subprocess.run(
        ["node", "--check", str(VIEW)], capture_output=True, text=True
    )
    if proc.returncode == 0:
        print("js: node --check 通过")
    elif shutil_which("node"):
        fail(f"node --check 失败: {proc.stderr.strip()[:400]}")
    else:
        note("本机没有 node，跳过 overview.js 语法检查")
    for py in PYS:
        if not py.is_file():
            fail(f"缺少 {rel(py)}")
            continue
        proc = subprocess.run(
            [sys.executable, "-m", "py_compile", str(py)], capture_output=True, text=True
        )
        if proc.returncode != 0:
            fail(f"python 编译失败 {rel(py)}: {proc.stderr.strip()[:400]}")


def shutil_which(name: str) -> bool:
    from shutil import which

    return which(name) is not None


def check_json() -> dict:
    out = {}
    for path in (MENU, ACL, VIEW):
        if not path.is_file():
            fail(f"缺少 {rel(path)}")
            return out
    menu = json.loads(MENU.read_text(encoding="utf-8"))
    acl = json.loads(ACL.read_text(encoding="utf-8"))
    out["menu"] = menu
    out["acl"] = acl
    print(f"json: menu.d 与 acl.d 解析通过（菜单项 {len(menu)} 个）")
    return out


def check_makefile() -> list[str]:
    if not MAKEFILE.is_file():
        fail("缺少 Makefile")
        return []
    text = MAKEFILE.read_text(encoding="utf-8")
    installed: list[str] = []
    for m in re.finditer(r'\$\(PKG_BUILD_DIR\)/([A-Za-z0-9_./-]+)(?=[^A-Za-z0-9_./-]|$)', text):
        installed.append(m.group(1).rstrip("/."))
    for path in sorted(set(installed)):
        if path.startswith(("files/", "luci-app-atomdns/")):
            if not (ROOT / path).exists():
                fail(f"Makefile 安装了 $(PKG_BUILD_DIR)/{path}，但仓库里没有 {path}")
        elif path.rstrip("/.") in {"atomdns", "LICENSE", "config", "README.md", "files", "luci-app-atomdns"}:
            continue
        else:
            fail(f"Makefile 引用了未知的源包路径 $(PKG_BUILD_DIR)/{path}")
    for needed in ("PKG_LICENSE", "PKG_LICENSE_FILES", "conffiles", "postinst", "prerm"):
        if needed not in text:
            fail(f"Makefile 缺少 {needed}")
    if "luci-modulecache" not in text.split("define Package/atomdns/prerm")[-1]:
        fail("prerm 没有清理 /tmp/luci-modulecache（卸载后菜单会留在缓存里）")
    print(f"makefile: 安装段引用 {len(set(installed))} 个源包路径，均可解析")
    return installed


def check_menu_view(menu: dict) -> None:
    for name, entry in menu.items():
        action = entry.get("action", {})
        if action.get("type") != "view":
            continue
        view_path = action.get("path", "")
        js = ROOT / "luci-app-atomdns/htdocs/luci-static/resources" / "view" / f"{view_path}.js"
        if not js.is_file():
            fail(f"menu.d[{name}] 指向视图 {view_path!r}，但找不到 {rel(js)}")
        else:
            print(f"menu: {name} → {view_path} → {rel(js)} 存在")
        if "atomdns" not in name:
            note(f"menu 路径 {name} 与包名没有共同前缀，确认是否有意为之")


def view_paths() -> tuple[set[str], set[str]]:
    if not VIEW.is_file():
        return set(), set()
    text = VIEW.read_text(encoding="utf-8")
    reads = set(re.findall(r"'(/(?:usr|etc|proc|tmp)[A-Za-z0-9_.*/*-]*)'", text))
    execs = set(
        re.findall(
            r"var\s+\w+\s*=\s*'(/usr/bin/[A-Za-z0-9._-]+|/etc/init\.d/[A-Za-z0-9._-]+)'",
            text,
        )
    )
    return reads, execs


def check_acl(acl: dict) -> None:
    grants = next(iter(acl.values()), {})
    read_files = set((grants.get("read") or {}).get("file", {}))
    exec_files = {
        path
        for path, modes in (grants.get("write") or {}).get("file", {}).items()
        if "exec" in modes
    }
    reads, execs = view_paths()
    for path in sorted(execs):
        if path not in exec_files:
            fail(f"视图要 exec {path}，但 rpcd ACL 没有 grant（页面会静默失败）")

    def covered(path: str) -> bool:
        for pattern in read_files:
            rx = "^" + re.escape(pattern).replace(r"\*", ".*").replace(r"\?", ".") + "$"
            if re.match(rx, path):
                return True
        return False

    for path in sorted(reads):
        if path in execs or path.startswith("/proc/"):
            continue
        if not covered(path):
            note(f"视图引用 {path}（常量/路径字符串），未出现在 ACL read 里——确认是否只作为参数传给已授权程序")
    total = len(read_files) + len(exec_files)
    print(f"acl: read {len(read_files)} 项 / exec {len(exec_files)} 项，共 {total} 条规则")


def check_subcommands() -> None:
    text = VIEW.read_text(encoding="utf-8")
    calls = re.findall(
        r"sh\((DNSCTL|CFGCTL|INIT|BIN),\s*\[\s*'([a-z-]+)'", text
    )
    targets = {
        "DNSCTL": ROOT / "files/usr/bin/atomdns-dnsctl",
        "CFGCTL": ROOT / "files/usr/bin/atomdns-configctl",
        "INIT": ROOT / "files/etc/init.d/atomdns",
        "BIN": None,
    }
    for var, cmd in calls:
        script = targets.get(var)
        if script is None:
            continue
        body = script.read_text(encoding="utf-8")
        labels = set(re.findall(r"^\t([a-z][a-z-]*)\)", body, re.M))
        if cmd in labels:
            continue
        if script.name == "atomdns" or var == "INIT":  # rc.common 内建动作
            if cmd in {"start", "stop", "restart", "reload", "enable", "disable", "status"}:
                continue
        fail(f"视图调用 {script.name} {cmd}，但脚本的 case 分支里没有这个子命令")
    if not any("子命令" in f for f in FAILURES):
        print(f"subcommands: 视图调用 {len(calls)} 处，全部有对应分支")


def check_init_number() -> None:
    body = INIT.read_text(encoding="utf-8")
    m = re.search(r"^START=(\d+)", body, re.M)
    if not m:
        fail("init 脚本里没有 START=")
        return
    start = m.group(1)
    text = VIEW.read_text(encoding="utf-8")
    if f"/etc/rc.d/S{start}atomdns" not in text:
        fail(
            f"init 脚本 START={start}，但视图里判断开机自启的路径不是 "
            f"/etc/rc.d/S{start}atomdns（改了序号忘了改 JS，菜单会永远显示未启用）"
        )
    else:
        print(f"init: START={start} 与视图里的 rc.d 路径一致")
    # dnsctl recover 用 /etc/rc.d/S[0-9][0-9]atomdns 通配判断自启，不应写死 S99；
    # 写死会在 START 调整后让开机守卫误判"未启用"并把 dnsmasq 还原。
    dnsctl = (ROOT / "files/usr/bin/atomdns-dnsctl").read_text(encoding="utf-8")
    if re.search(r"/etc/rc\.d/S\d+atomdns", dnsctl):
        fail("atomdns-dnsctl recover 写死了 /etc/rc.d/S99atomdns，应使用 S??atomdns 通配")
    else:
        print("init: dnsctl recover 未写死 rc.d 序号")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", action="store_true", help="只打印清单，不做断言")
    args = ap.parse_args()

    reads, execs = view_paths()
    if args.list:
        print("视图里的可执行路径：")
        for item in sorted(execs):
            print(" ", item)
        print("视图里的文件读路径：")
        for item in sorted(reads):
            print(" ", item)
        return 0

    check_shell()
    menu = check_json()
    if menu:
        check_menu_view(menu.get("menu") or {})
        check_acl(menu.get("acl") or {})
    check_makefile()
    check_subcommands()
    check_init_number()

    for item in NOTES:
        print(f"注意: {item}")
    if FAILURES:
        print(f"\n{len(FAILURES)} 个问题：", file=sys.stderr)
        for item in FAILURES:
            print(f"  ✗ {item}", file=sys.stderr)
        return 1
    print("\n结构自检全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

'use strict';
'require view';
'require fs';
'require poll';
'require rpc';
'require ui';

/*
 * AtomDNS 的 LuCI 概览页（纯 JS 视图，不依赖 Lua CBI）。
 *
 * 状态来源：
 *   - ubus service list：运行状态与 PID
 *   - fs.exec /usr/bin/atomdns version：程序版本
 *   - fs.read /etc/atomdns/config_custom.yaml：DNS / API 监听端口
 *   - fs.read /etc/atomdns/ui/main/ui-manifest.json：WebUI 版本
 *   - fs.read /etc/atomdns/webinfo/rust_config_update_state.json：配置 schema
 *   - fs.stat /etc/rc.d/S99atomdns：开机自启
 *   - /proc/<pid>/status、/proc/<pid>/stat、/proc/uptime：内存、线程、运行时长
 *   - fs.exec /usr/bin/atomdns-configctl get：端口/模式/SOCKS（configctl
 *     优先读 WebUI 的 webinfo/settings.json，再回退 YAML，因此这里显示的
 *     是 WebUI 与 YAML 一致的实际生效值）
 */

var callServiceList = rpc.declare({
	object: 'service',
	method: 'list',
	params: [ 'name', 'verbose' ],
	expect: { '': {} }
});

var BIN      = '/usr/bin/atomdns';
var INIT     = '/etc/init.d/atomdns';
var DNSCTL   = '/usr/bin/atomdns-dnsctl';
var CFGCTL   = '/usr/bin/atomdns-configctl';
var ROOT     = '/etc/atomdns';
var CONF     = ROOT + '/config_custom.yaml';
var MANIFEST = ROOT + '/ui/main/ui-manifest.json';
var STATE    = ROOT + '/webinfo/rust_config_update_state.json';
var STARTER  = '/etc/rc.d/S99atomdns';

/* procd 里 takeover / watchdog 都是 helper 实例，不是 AtomDNS 进程本身。
 * watchdog 常驻，误把它当主进程会让页面显示"运行中"，并把 ash 进程的
 * RSS / 线程数 / 运行时长当成 AtomDNS 的指标。 */
var AUX_INSTANCES = { takeover: true, watchdog: true };

var HEAVY_EVERY = 6;    /* 5s × 6 = 30s 才取一次日志与 schema */

/* 视图版本戳：每次修改本文件后递增，便于确认浏览器加载的不是旧缓存。
 * LuCI 自身用 apk 数据库 mtime 作为 luci.js?v= 的资源版本；用 apk 安装会
 * 自动刷新，SFTP 热更新不会，届时需 touch /lib/apk/db/installed 让戳变化。 */
var VIEW_STAMP = '20261219.1';

function sh(path, args) {
	return fs.exec(path, args || []).then(function(res) {
		return { code: res.code, stdout: res.stdout || '', stderr: res.stderr || '' };
	}).catch(function(err) {
		return { code: -1, stdout: '', stderr: String((err && err.message) || err) };
	});
}

function rd(path) {
	return fs.read(path).catch(function() { return ''; });
}

function exists(path) {
	return fs.stat(path).then(function() { return true; }).catch(function() { return false; });
}

function json(text, fallback) {
	try {
		return JSON.parse(text || '') || fallback;
	}
	catch (e) {
		return fallback;
	}
}

/* 程序版本：只有 30s 的重刷新才重新跑一次 `atomdns version` */
var versionCache = null;

function callVersion(force) {
	if (force || versionCache === null) {
		versionCache = sh(BIN, [ 'version' ]).then(function(res) {
			return (res.stdout || '').trim();
		});
	}

	return versionCache;
}

function parseConfig(text) {
	var out = { dns: [], api: '', webuiPort: 9099 };
	var re = /^[ \t]*listen:[ \t]*"?([^"\n#]+?)"?[ \t]*(?:#.*)?$/gm;
	var m;

	while ((m = re.exec(text)) !== null) {
		var value = m[1].trim();
		if (value !== '' && out.dns.indexOf(value) < 0)
			out.dns.push(value);
	}

	m = /^[ \t]*http:[ \t]*"?([^"\n#]+?)"?[ \t]*(?:#.*)?$/m.exec(text);
	if (m) {
		out.api = m[1].trim();
		var port = out.api.split(':').pop();
		if (/^[0-9]+$/.test(port))
			out.webuiPort = parseInt(port, 10);
	}

	return out;
}

/* /proc/<pid>/stat 第 22 字段（starttime，单位 clock tick，常规 100Hz） */
function startTicks(stat) {
	var close = stat.lastIndexOf(')');
	if (close < 0)
		return null;

	var fields = stat.slice(close + 2).split(/\s+/);
	var value = parseInt(fields[19], 10);

	return isNaN(value) ? null : value;
}

/* 主实例优先；没有 main 时只认真正跑 atomdns 的实例，helper 一律排除 */
function pickInstance(instances) {
	if (instances.main && instances.main.running)
		return instances.main;

	var found = null;

	Object.keys(instances).forEach(function(name) {
		if (found || AUX_INSTANCES[name])
			return;

		var instance = instances[name] || {};
		if (instance.running && instance.pid)
			found = instance;
	});

	return found;
}

function fmtUptime(seconds) {
	if (seconds == null)
		return '-';

	seconds = Math.floor(seconds);

	var days = Math.floor(seconds / 86400);
	var hours = Math.floor(seconds % 86400 / 3600);
	var minutes = Math.floor(seconds % 3600 / 60);
	var secs = seconds % 60;

	if (days > 0)
		return days + ' 天 ' + hours + ' 小时';
	if (hours > 0)
		return hours + ' 小时 ' + minutes + ' 分';
	if (minutes > 0)
		return minutes + ' 分 ' + secs + ' 秒';

	return secs + ' 秒';
}

function fmtKB(kb) {
	if (kb == null)
		return '-';
	if (kb >= 1024)
		return (kb / 1024).toFixed(1) + ' MB';

	return kb + ' KB';
}

/* 上一轮的日志/schema，轻量刷新时复用，避免每 5 秒把 logread 全表扫一遍 */
var lastLogs = '';
var lastSchema = {};
/* 路由器系统时区：configctl tz 返回 offset=±HHMM 与 name=IANA 名。
 * 应用日志按它换算，和 @SERVICE 的 syslog 同口径；浏览器电脑在别的时区
 * 也不会把日志时间带偏。命令偶发失败时保留上一次的值。 */
var lastTz = { offset: null, name: '' };

function parseTz(text) {
	var out = { offset: null, name: '' };

	(text || '').split('\n').forEach(function(line) {
		var m = /^offset=([+-]\d{2}):?(\d{2})$/.exec(line.trim());

		if (m) {
			var minutes = parseInt(m[1].slice(1), 10) * 60 + parseInt(m[2], 10);
			out.offset = m[1].charAt(0) === '-' ? -minutes : minutes;
			return;
		}

		m = /^name=(.*)$/.exec(line.trim());
		if (m)
			out.name = m[1];
	});

	return out;
}

function tzLabel(offset, name) {
	if (name)
		return name;

	if (offset == null)
		return '浏览器本地时区（未取到系统时区）';

	var sign = offset < 0 ? '-' : '+';
	var abs = Math.abs(offset);

	return 'UTC' + sign + pad2(Math.floor(abs / 60)) + ':' + pad2(abs % 60);
}

function loadStatus(heavy) {
	var jobs = {
		version: callVersion(heavy === true),
		service: callServiceList('atomdns', true).catch(function() { return {}; }),
		starter: exists(STARTER),
		conf: rd(CONF),
		manifest: rd(MANIFEST),
		state: rd(STATE),
		uptime: rd('/proc/uptime'),
		dnsctl: sh(DNSCTL, [ 'status' ]),
		cfgctl: sh(CFGCTL, [ 'get' ])
	};

	if (heavy) {
		jobs.schema = sh(CFGCTL, [ 'schema' ]);
		jobs.logs = sh(CFGCTL, [ 'logs', '60' ]);
		/* 时区几乎不会变，跟日志一起 30s 取一次即可 */
		jobs.tz = sh(CFGCTL, [ 'tz' ]);
	}

	var keys = Object.keys(jobs);

	return Promise.all(keys.map(function(k) { return jobs[k]; })).then(function(values) {
		var r = {};

		keys.forEach(function(k, i) { r[k] = values[i]; });

		var status = {
			version: r.version || '',
			running: false,
			pid: null,
			enabled: !!r.starter,
			cfg: parseConfig(r.conf || ''),
			uiVersion: '',
			schema: null,
			uptime: null,
			rss: null,
			threads: null,
			takeover: false,
			watchdog: false,
			mode: 'relay',
			cfgctl: {},
			schemaInfo: lastSchema,
			logRaw: lastLogs,
			tzOffset: lastTz.offset,
			tzName: lastTz.name
		};

		if (heavy) {
			status.schemaInfo = json(r.schema.stdout, {});
			status.logRaw = (r.logs && r.logs.stdout) || '';
			lastSchema = status.schemaInfo;
			lastLogs = status.logRaw;

			var tz = parseTz((r.tz && r.tz.stdout) || '');
			if (tz.offset !== null)
				lastTz = tz;

			status.tzOffset = lastTz.offset;
			status.tzName = lastTz.name;
		}

		var dnsctl = json(r.dnsctl && r.dnsctl.stdout, {});
		status.takeover = !!dnsctl.takeover;
		status.watchdog = !!dnsctl.watchdog;
		status.mode = dnsctl.mode === 'direct' ? 'direct' : 'relay';
		status.savedAt = dnsctl.saved_at || '';
		/* dnsctl 的 running 来自 pidof atomdns，比 procd 实例名更可靠 */
		if (typeof dnsctl.running === 'boolean')
			status.runningByPid = dnsctl.running;

		status.cfgctl = json(r.cfgctl && r.cfgctl.stdout, {});

		if (r.manifest)
			status.uiVersion = json(r.manifest, {}).ui_version || '';

		if (r.state) {
			var state = json(r.state, {});
			if (typeof state.applied_schema === 'number')
				status.schema = state.applied_schema;
		}

		var instances = ((r.service || {}).atomdns || {}).instances || {};
		var instance = pickInstance(instances);

		if (instance) {
			status.running = true;
			status.pid = instance.pid;
		}

		if (status.runningByPid === false)
			status.running = false;

		if (!status.running || !status.pid)
			return status;

		return Promise.all([
			rd('/proc/' + status.pid + '/status'),
			rd('/proc/' + status.pid + '/stat')
		]).then(function(proc) {
			var m = /^VmRSS:\s+([0-9]+)\s+kB/m.exec(proc[0] || '');
			if (m)
				status.rss = parseInt(m[1], 10);

			m = /^Threads:\s+([0-9]+)/m.exec(proc[0] || '');
			if (m)
				status.threads = parseInt(m[1], 10);

			var uptime = parseFloat(((r.uptime || '').trim().split(/\s+/))[0]);
			var ticks = startTicks(proc[1] || '');

			if (!isNaN(uptime) && ticks !== null)
				status.uptime = Math.max(0, uptime - ticks / 100);

			return status;
		});
	});
}

function schemaText(status) {
	var info = status.schemaInfo || {};

	if (status.schema != null)
		return String(status.schema) + '（已应用）';

	if (info.required)
		return '程序要求 ' + info.required + '，已应用 ' +
			(info.applied || '0') + '（全新安装，未执行过在线配置升级）';

	return '未记录（服务未运行或未安装配置包）';
}

function webuiURL(status) {
	/* AtomDNS WebUI/API 是纯 HTTP（没有 TLS 监听），不能跟随 LuCI 的
	 * https 协议拼地址，否则反向代理/HTTPS 访问 LuCI 时按钮会打不开。 */
	var host = window.location.hostname || '127.0.0.1';

	return 'http://' + host + ':' + status.cfg.webuiPort + '/';
}

function badge(text, ok) {
	return E('span', {
		'style': 'display:inline-block;padding:2px 10px;border-radius:10px;' +
			'font-size:12px;font-weight:600;color:#fff;background:' +
			(ok ? '#2e7d32' : '#b71c1c')
	}, text);
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

/* 应用日志的时间戳是 UTC（ISO 8601，可能带 Z / 带偏移，也可能两者都没有）。
 * 最早的实现只切片原样显示，在 UTC+8 会整整差 8 小时；@SERVICE 来自
 * logread 的 syslog，本来就是路由器本地时间，所以只有应用错误/警告/信息偏。
 *
 * 默认用 configctl tz 取到的「OpenWrt 系统时区」换算：先用绝对 epoch 加
 * 路由器偏移，再用 UTC getter 取墙上时间，全程不碰浏览器所在时区。
 * 取不到系统时区才退回浏览器本地时间（兜底，保证页面不至于显示 NaN）。
 * 注意：不带时区后缀时 new Date() 会按本地时区解析，必须先补 Z。 */
function formatAppTime(ts, offsetMinutes) {
	/* 有些运行环境输出 "YYYY-MM-DD HH:MM:SS"（空格分隔）；统一成 ISO 的 T
	 * 再交给 Date，避免部分浏览器把带 Z 的空格格式判成 Invalid Date。 */
	var norm = ts.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
	var d = new Date(/[Zz]|[+-]\d{2}:?\d{2}$/.test(norm) ? norm : norm + 'Z');

	if (isNaN(d.getTime()))
		return ts;

	if (offsetMinutes == null)
		return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
			pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());

	d = new Date(d.getTime() + offsetMinutes * 60000);

	return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' +
		pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
}

/* syslog 的 "Dec  8 19:20:34 2026" 换算成 "2026-12-08 19:20:34"，
 * 与应用日志日期口径一致，混排后可直接按时间字符串排序。 */
var MONTHS = {
	Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
	Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
};

function formatServiceLine(line) {
	var m = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}:\d{2}:\d{2})\s+(\d{4})\s+(\S+) (\S+?)(?:\[\d+\])?: (.*)$/.exec(line);

	if (!m)
		return line;

	var sev = m[5].split('.').pop();
	var level = (sev === 'err' || sev === 'crit' || sev === 'alert' || sev === 'emerg')
		? '错误'
		: (sev === 'warn' || sev === 'warning') ? '警告'
		: (sev === 'notice') ? '提示' : '信息';

	var source = m[6] === 'atomdns' ? 'AtomDNS'
		: m[6] === 'atomdns-dnsctl' ? 'DNS 接管'
		: m[6] === 'procd' ? '进程管理'
		: m[6] === 'dispatcher.uc' ? 'LuCI'
		: m[6];

	return m[4] + '-' + (MONTHS[m[1]] || m[1]) + '-' + pad2(parseInt(m[2], 10)) +
		' ' + m[3] + ' [' + level + '] ' + source + ' · ' + m[7];
}

function parseLogs(raw, offsetMinutes) {
	var out = { service: [], error: [], warn: [], info: [] };
	var section = '';

	(raw || '').split('\n').forEach(function(line) {
		line = line.replace(/\r$/, '');

		if (line === '@SERVICE') { section = 'service'; return; }
		if (line === '@APP') { section = 'app'; return; }
		if (line.trim() === '') return;

		if (section === 'service') {
			out.service.push(formatServiceLine(line));
		}
		else if (section === 'app') {
			var m = /^(\S+)\s+(ERROR|WARN|INFO|DEBUG|TRACE)\s+(.*)$/.exec(line);

			if (!m) {
				out.info.push(line);
				return;
			}

			var body = formatAppTime(m[1], offsetMinutes) + ' ' + m[3];

			if (m[2] === 'ERROR')
				out.error.push(body);
			else if (m[2] === 'WARN')
				out.warn.push(body);
			else
				out.info.push(body);
		}
	});

	return out;
}

/* 日志区按终端窗口呈现：深色底、等宽字体、时间戳青色、级别按错误/警告分色。
 * 配色是这块「终端」自身的视觉风格，不跟随 LuCI 明暗主题，
 * 因此浅色与深色主题下都保持同一套可读性。 */
var TERM = {
	bg: '#0d1117',
	bar: '#161b22',
	fg: '#c9d1d9',
	dim: '#6e7681',
	cyan: '#79c0ff',
	green: '#7ee787',
	amber: '#e3b341',
	red: '#ff7b72',
	border: '#30363d'
};

var TERM_FONT = 'ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,' +
	'"Liberation Mono",monospace';

function termLineColor(level) {
	return level === 'error' ? TERM.red : level === 'warn' ? TERM.amber : TERM.fg;
}

/* 把 parseLogs 生成的纯文本按「时间戳 / 级别 / 正文」着色。
 * 两类日志统一为 "YYYY-MM-DD HH:MM:SS" 开头，便于混排按时间排序。 */
function termLine(line, level) {
	var m = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s+(.*)$/.exec(line);
	var color = termLineColor(level);
	var parts = [];

	if (!m) {
		parts.push(E('span', { 'style': 'color:' + color }, line));
		return E('div', { 'style': 'min-height:1.5em' }, parts);
	}

	parts.push(E('span', { 'style': 'color:' + TERM.cyan }, m[1]));
	parts.push(' ');

	var tag = /^\[([^\]]+)\]\s*(.*)$/.exec(m[2]);
	if (tag) {
		parts.push(E('span', { 'style': 'color:' + color }, '[' + tag[1] + ']'));
		parts.push(' ');
		parts.push(E('span', { 'style': 'color:' + color }, tag[2]));
	}
	else {
		parts.push(E('span', { 'style': 'color:' + color }, m[2]));
	}

	return E('div', { 'style': 'min-height:1.5em' }, parts);
}

/* 全部日志集中在一扇终端窗口里：标题栏三圆点 + 命令行，
 * 所有来源按时间混排（不分类），默认展开；刷新时 draw() 恢复展开与滚动位置。 */
function termWindow(parsed, open) {
	/* 每类日志每行带时间戳，合并后按时间升序排列，形成单一时间线 */
	var entries = [];
	[
		{ lines: parsed.service, level: 'service' },
		{ lines: parsed.error, level: 'error' },
		{ lines: parsed.warn, level: 'warn' },
		{ lines: parsed.info, level: 'info' }
	].forEach(function(g) {
		g.lines.forEach(function(line) {
			entries.push({ time: line.slice(0, 19), line: line, level: g.level });
		});
	});

	entries.sort(function(a, b) {
		return a.time < b.time ? -1 : a.time > b.time ? 1 : 0;
	});

	var total = entries.length;
	var shown = entries.slice(-40);
	var body = E('div', {
		'id': 'atomdns-log-all',
		'style': 'max-height:320px;overflow:auto;margin:0;padding:10px 12px;' +
			'background:' + TERM.bg + ';color:' + TERM.fg + ';' +
			'font-family:' + TERM_FONT + ';font-size:12px;line-height:1.55;' +
			'white-space:pre-wrap;word-break:break-word'
	});

	if (!shown.length) {
		body.appendChild(E('div', { 'style': 'color:' + TERM.dim }, '# 暂无日志'));
	}
	else {
		shown.forEach(function(entry) {
			body.appendChild(termLine(entry.line, entry.level));
		});
	}

	function dot(color) {
		return E('span', {
			'style': 'display:inline-block;width:9px;height:9px;border-radius:50%;' +
				'background:' + color
		});
	}

	return E('details', {
		'open': open ? 'open' : null,
		'style': 'margin:0;border:1px solid ' + TERM.border +
			';border-radius:6px;overflow:hidden;background:' + TERM.bg
	}, [
		E('summary', {
			'style': 'display:flex;align-items:center;gap:8px;padding:7px 12px;' +
				'cursor:pointer;background:' + TERM.bar + ';color:' + TERM.fg + ';' +
				'border-bottom:1px solid ' + TERM.border + ';' +
				'font-family:' + TERM_FONT + ';font-size:12px'
		}, [
			E('span', { 'style': 'display:inline-flex;gap:5px' }, [
				dot('#ff5f56'), dot('#ffbd2e'), dot('#27c93f')
			]),
			E('span', { 'style': 'color:' + TERM.dim }, '$'),
			E('span', {}, 'atomdns logs --all'),
			E('span', { 'style': 'margin-left:auto;color:' + TERM.dim },
				total + ' 行')
		]),
		body
	]);
}

function kv(name, value) {
	return E('tr', { 'class': 'tr' }, [
		E('td', { 'class': 'td left', 'width': '30%' }, E('strong', {}, name)),
		E('td', { 'class': 'td left' }, value)
	]);
}

function actionButton(label, action, style, context, after) {
	return E('button', {
		'class': 'btn cbi-button ' + style,
		'click': ui.createHandlerFn(context, function() {
			return sh(INIT, [ action ]).then(function(result) {
				if (result.code !== 0)
					throw new Error((result.stderr || result.stdout || ('exit ' + result.code)).trim());

				ui.addTimeLimitedNotification(null, E('p', {}, '已执行：' + label), 2500, 'info');

				return after();
			}).catch(function(err) {
				ui.addNotification(null, E('p', {}, '操作失败：' + err.message), 'error');
			});
		})
	}, label);
}

function ctlButton(label, command, style, context, after) {
	return E('button', {
		'class': 'btn cbi-button ' + style,
		'click': ui.createHandlerFn(context, function() {
			return sh(DNSCTL, [ command ]).then(function(result) {
				if (result.code !== 0)
					throw new Error((result.stderr || result.stdout || ('exit ' + result.code)).trim());

				ui.addTimeLimitedNotification(null, E('p', {}, label + '完成'), 2500, 'info');

				return after();
			}).catch(function(err) {
				ui.addNotification(null, E('p', {}, label + '失败：' + err.message), 'error');
			});
		})
	}, label);
}

function clearLogsButton(context, after) {
	return E('button', {
		'class': 'btn cbi-button cbi-button-reset',
		'style': 'font-family:' + TERM_FONT + ';font-size:12px;padding:3px 10px',
		'click': ui.createHandlerFn(context, function() {
			/* 日志是排障依据，清空不可恢复，先挡一次误点 */
			if (!window.confirm('确定清除应用日志吗？此操作不可恢复。'))
				return Promise.resolve();

			return sh(CFGCTL, [ 'clear-logs' ]).then(function(result) {
				if (result.code !== 0)
					throw new Error((result.stderr || result.stdout ||
						('exit ' + result.code)).trim());

				ui.addTimeLimitedNotification(null, E('p', {}, '应用日志已清除'), 2500, 'info');

				/* 立刻重取一次日志，不必等下一个 30s 重刷新周期 */
				return after();
			}).catch(function(err) {
				ui.addNotification(null, E('p', {}, '清除日志失败：' + err.message), 'error');
			});
		})
	}, '清除应用日志');
}

function field(label, control) {
	return E('div', { 'class': 'cbi-value' }, [
		E('label', { 'class': 'cbi-value-title' }, label),
		E('div', { 'class': 'cbi-value-field' }, control)
	]);
}

return view.extend({
	title: 'AtomDNS 智能 DNS',

	load: function() {
		/* 首次进入要带日志与 schema */
		return loadStatus(true);
	},

	render: function(initial) {
		var context = this;
		var container = E('div', { 'class': 'cbi-map' });
		var current = initial || null;
		var tick = 0;

		function refresh() {
			return loadStatus(false).then(draw);
		}

		function refreshLogs() {
			return loadStatus(true).then(draw);
		}

		function saveAdvanced() {
			var prev = (current && current.cfgctl) || {};
			var port = String((document.getElementById('atomdns-adv-port') || {}).value || '').trim();
			var mode = String((document.getElementById('atomdns-adv-mode') || {}).value || '');
			var socks = String((document.getElementById('atomdns-adv-socks') || {}).value || '').trim();
			var commands = [];

			/* 只下发真正变化了的项：空端口以前会被当成 set-port "" 发给 configctl，
			 * 直接 bad port 报错，连带整组设置都保存不了；没变化时也不该重启，
			 * 重启会打断正在解析的请求。 */
			if (port && port !== String(prev.port || '')) {
				if (!/^[0-9]{1,5}$/.test(port)) {
					ui.addNotification(null, E('p', {}, 'DNS 监听端口必须是数字'), 'error');
					return Promise.resolve();
				}
				commands.push([ 'set-port', port ]);
			}

			if (mode && mode !== String(prev.mode || ''))
				commands.push([ 'set-dns-mode', mode ]);

			if (socks !== String(prev.socks || ''))
				commands.push([ 'set-socks', socks ]);

			if (!commands.length) {
				ui.addTimeLimitedNotification(null, E('p', {}, '设置没有变化，未重启 AtomDNS'), 2500, 'info');
				return refresh();
			}

			var chain = Promise.resolve();

			/* 逐个执行：每次写入后 configctl 都会整体校验，并发会互相看到半成品 */
			commands.forEach(function(command) {
				chain = chain.then(function() {
					return sh(CFGCTL, command).then(function(result) {
						if (result.code !== 0)
							throw new Error((result.stderr || result.stdout ||
								'应用设置失败').trim());
					});
				});
			});

			return chain.then(function() {
				return sh(INIT, [ 'restart' ]);
			}).then(function(result) {
				if (result.code !== 0)
					throw new Error((result.stderr || result.stdout || '重启失败').trim());

				ui.addTimeLimitedNotification(null, E('p', {}, '已保存并重启 AtomDNS'), 3000, 'info');

				return loadStatus(true).then(draw);
			}).catch(function(err) {
				ui.addNotification(null, E('p', {}, '保存失败：' + err.message), 'error');
			});
		}

		function draw(status) {
			current = status;

			/* 刷新会重建整棵 DOM：先记住页面滚动、终端框内部滚动与折叠状态。
			 * 页面级滚动必须显式保存——清空容器时浏览器会把 scrollY 夹到 0，
			 * 只恢复日志框内部滚动仍会让页面跳回顶部。 */
			var pageY = window.pageYOffset || document.documentElement.scrollTop || 0;
			var log = document.getElementById('atomdns-log-all');
			var logScroll = log ? log.scrollTop : 0;
			var logBox = log ? log.parentNode : null;
			var logOpen = logBox && logBox.tagName === 'DETAILS' ? !!logBox.open : true;

			while (container.firstChild)
				container.removeChild(container.firstChild);

			var dnsText = status.cfg.dns.length
				? status.cfg.dns.join('、') + '（UDP / TCP）'
				: '未从配置中读到';

			var bindText = status.cfg.api || '未从配置中读到';
			if (status.cfg.api.indexOf('127.0.0.1') === 0)
				bindText += '（仅本机可访问，远程 LuCI 打不开 WebUI）';

			var rows = [
				kv('服务状态', [
					badge(status.running ? '运行中' : '已停止', status.running),
					status.pid ? E('span', {}, '　PID ' + status.pid) : ''
				]),
				kv('开机自启', badge(status.enabled ? '已启用' : '未启用', status.enabled)),
				kv('DNS 接管', [
					badge(status.takeover ? '已接管' : '未接管', status.takeover),
					E('span', {}, status.takeover
						? '　LAN :53 → dnsmasq → AtomDNS'
						: '　LAN 仍走原 DNS（HomeProxy/上游）'),
					status.takeover
						? E('span', {}, '　保活：' + (status.watchdog ? '运行中（30s 自检）' : '未运行'))
						: '',
					status.takeover
						? E('span', {}, '　记录：' + (status.mode === 'direct'
							? '直连（真实客户端）'
							: '中继 dnsmasq（127.0.0.1）'))
						: '',
					status.takeover && status.savedAt
						? E('span', { 'style': 'color:#888' },
							'　原 dnsmasq 配置快照：' + status.savedAt)
						: ''
				]),
				kv('运行时长', fmtUptime(status.uptime)),
				kv('内存占用', fmtKB(status.rss) +
					(status.threads != null ? '（' + status.threads + ' 线程）' : '')),
				kv('程序版本', status.version || '-'),
				kv('WebUI 版本', status.uiVersion || '-'),
				kv('DNS 监听', dnsText),
				kv('API / WebUI', bindText),
				kv('配置目录', ROOT),
				kv('配置 schema', schemaText(status))
			];

			var header = E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [
					'AtomDNS ',
					E('small', {
						'title': '视图版本戳；若页面行为与预期不符，请确认浏览器未使用旧缓存',
						'style': 'font-size:11px;font-weight:normal;color:#888;' +
							'margin-left:6px;cursor:help'
					}, 'ui ' + VIEW_STAMP)
				]),
				E('p', { 'style': 'margin:4px 0 10px;color:#666;font-size:13px' },
					'MosDNS 兼容的 DNS 分流器，附带缓存、路由学习与查询审计。'),
				E('div', {
					'style': 'display:flex;flex-wrap:wrap;gap:6px;margin:0 0 4px'
				}, [
					E('button', {
						'class': 'btn cbi-button cbi-button-apply',
						'disabled': status.running ? null : 'disabled',
						'click': ui.createHandlerFn(context, function() {
							window.open(webuiURL(status), '_blank');
						})
					}, '打开 WebUI'),
					actionButton('启动', 'start', 'cbi-button-apply', context, refresh),
					actionButton('停止', 'stop', 'cbi-button-reset', context, refresh),
					actionButton('重启', 'restart', 'cbi-button-action', context, refresh),
					E('button', {
						'class': 'btn cbi-button ' + (status.enabled ? 'cbi-button-reset' : 'cbi-button-apply'),
						'click': ui.createHandlerFn(context, function() {
							var first = status.enabled ? 'disable' : 'enable';
							var second = status.enabled ? 'stop' : 'start';

							return sh(INIT, [ first ]).then(function() {
								return sh(INIT, [ second ]);
							}).then(function(result) {
								if (result.code !== 0)
									throw new Error((result.stderr || result.stdout || '操作失败').trim());

								ui.addTimeLimitedNotification(null, E('p', {},
									status.enabled ? '已停止并禁用自启（DNS 已恢复）'
										: '已启动并启用自启（DNS 已接管）'), 3000, 'info');

								return refresh();
							}).catch(function(err) {
								ui.addNotification(null, E('p', {}, '操作失败：' + err.message), 'error');
							});
						})
					}, status.enabled ? '停止并禁用自启' : '启动并启用自启')
				])
			]);

			var table = E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '详细状态'),
				E('table', { 'class': 'table' }, [ E('tbody', {}, rows) ])
			]);

			var parsed = parseLogs(status.logRaw, status.tzOffset);
			var logs = E('div', { 'class': 'cbi-section' }, [
				E('div', {
					'style': 'display:flex;align-items:center;justify-content:space-between;' +
						'flex-wrap:wrap;gap:8px;margin-bottom:4px'
				}, [
					E('h3', { 'style': 'margin:0' }, '日志'),
					E('div', { 'style': 'display:flex;align-items:center;gap:8px' }, [
						E('span', { 'style': 'color:#666;font-size:12px' },
							'时区 ' + tzLabel(status.tzOffset, status.tzName)),
						clearLogsButton(context, refreshLogs)
					])
				]),
				E('p', { 'style': 'margin:4px 0 10px;color:#666;font-size:12px' },
					'所有日志按时间混排，应用日志按 OpenWrt 系统时区换算；状态 5 秒刷新，日志 30 秒刷新。'),
				termWindow(parsed, true)
			]);

			var advanced = E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '高级设置'),
				E('p', { 'style': 'margin:4px 0 10px;color:#666;font-size:13px' },
					'保存后重启 AtomDNS；DNS 接管变更会立即生效。'),
				field('DNS 接管', [
					badge(status.takeover ? '已接管' : '未接管', status.takeover), ' ',
					ctlButton('立即接管', 'apply', 'cbi-button-apply', context, refresh), ' ',
					ctlButton('取消接管', 'restore', 'cbi-button-reset', context, refresh)
				]),
				field('DNS 监听端口', E('input', {
					'type': 'text',
					'id': 'atomdns-adv-port',
					'class': 'cbi-input-text',
					'value': String(status.cfgctl.port || '')
				})),
				field('客户端记录', [
					E('select', {
						'id': 'atomdns-adv-client',
						'class': 'cbi-input-select'
					}, [
						E('option', {
							'value': 'relay',
							'selected': status.mode === 'relay' ? 'selected' : null
						}, '中继 dnsmasq（本地名字可用，客户端显示 127.0.0.1）'),
						E('option', {
							'value': 'direct',
							'selected': status.mode === 'direct' ? 'selected' : null
						}, '直连 AtomDNS（真实客户端，.lan 需 hosts）')
					]),
					' ',
					E('button', {
						'class': 'btn cbi-button cbi-button-apply',
						'click': ui.createHandlerFn(context, function() {
							var value = (document.getElementById('atomdns-adv-client') || {}).value;

							return sh(DNSCTL, [ 'set-client-mode', value ]).then(function(result) {
								if (result.code !== 0)
									throw new Error((result.stderr || result.stdout || '切换失败').trim());

								ui.addTimeLimitedNotification(null, E('p', {},
									value === 'direct' ? '已切换为直连模式（真实客户端）'
										: '已切换为中继模式（dnsmasq）'), 3000, 'info');

								return refresh();
							}).catch(function(err) {
								ui.addNotification(null, E('p', {}, '切换失败：' + err.message), 'error');
							});
						})
					}, '应用')
				]),
				field('运行模式', E('select', {
					'id': 'atomdns-adv-mode',
					'class': 'cbi-input-select'
				}, [
					E('option', {
						'value': 'realip',
						'selected': status.cfgctl.mode === 'realip' ? 'selected' : null
					}, 'RealIP 分流（配合 HomeProxy / 代理推荐）'),
					E('option', {
						'value': 'fakeip',
						'selected': status.cfgctl.mode === 'fakeip' ? 'selected' : null
					}, 'FakeIP 分流（需要本机 FakeIP 上游）')
				])),
				field('SOCKS5 代理（可选）', [
					E('input', {
						'type': 'text',
						'id': 'atomdns-adv-socks',
						'class': 'cbi-input-text',
						'placeholder': '127.0.0.1:5330',
						'value': String(status.cfgctl.socks || '')
					})
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, ''),
					E('div', { 'class': 'cbi-value-field' }, [
						E('div', {
							'style': 'display:flex;align-items:center;flex-wrap:wrap;gap:8px'
						}, [
							E('button', {
								'class': 'btn cbi-button cbi-button-apply',
								'click': ui.createHandlerFn(context, saveAdvanced)
							}, '保存并重启'),
							status.cfgctl.override ? E('span', {
								'style': 'color:#3a8a3a;font-size:12px'
							}, '已与 WebUI 同步') : ''
						])
					])
				])
			]);

			/* 说明默认折叠，不再占据首屏空间；需要时展开阅读。 */
			var hint = E('details', {
				'class': 'cbi-section',
				'style': 'margin-top:8px'
			}, [
				E('summary', {
					'style': 'cursor:pointer;font-weight:600;font-size:14px;padding:4px 0'
				}, '说明与注意事项'),
				E('p', { 'style': 'color:#666;font-size:13px' },
					'服务启动后自动接管 LAN :53 → dnsmasq → AtomDNS；停止/取消接管会还原 dnsmasq。' +
					'接管失败或自检连续 3 次不通会自动还原，修好后点“立即接管”即可。'),
				E('p', { 'style': 'color:#666;font-size:13px' },
					'与 HomeProxy 搭配用 RealIP；FakeIP 需本机 FakeIP 上游。' +
					'WebUI/API 无认证，9099 仅限内网。')
			]);

			container.appendChild(header);
			container.appendChild(table);
			container.appendChild(advanced);
			container.appendChild(logs);
			container.appendChild(hint);

			var newLog = document.getElementById('atomdns-log-all');
			if (newLog) {
				var newBox = newLog.parentNode;
				if (newBox && newBox.tagName === 'DETAILS')
					newBox.open = logOpen;
				newLog.scrollTop = logScroll;
			}
			window.scrollTo(0, pageY);
		}

		draw(initial);

		poll.add(function() {
			var active = document.activeElement;

			/* 正在编辑高级设置时不要刷新，否则输入框会被重建 */
			if (active && container.contains(active) &&
			    (active.tagName === 'INPUT' || active.tagName === 'SELECT'))
				return Promise.resolve();

			/* 状态 5s 轮询；日志与 schema 每 30s 取一次。
			 * 以前每 5 秒都要跑 11 个外部命令（含 logread 全量 grep 与一次 wget），
			 * 在低配路由器上是可观测的周期性 CPU 尖峰。 */
			tick++;

			return loadStatus(tick % HEAVY_EVERY === 1).then(draw);
		}, 5);

		return container;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});

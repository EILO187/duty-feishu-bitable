// ============================================================
// 鍛ㄥ叚鍊肩彮鎶ュ悕 - 鏈湴鏈嶅姟鍣紙闆朵緷璧栫増锛?// 鐩存帴杩愯锛歯ode server.js
// 鏃犻渶 npm install锛屾棤闇€澶栫綉锛屽眬鍩熺綉鍐呮墍鏈変汉鍙闂?// ============================================================

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

// ====== 鍔犺浇閰嶇疆 ======
// 优先使用环境变量（Zeabur 部署），其次读取 config.json（本地开发）
let CFG = {};

// 从环境变量读取
if (process.env.FEISHU_APP_ID) {
    CFG = {
        FEISHU_APP_ID: process.env.FEISHU_APP_ID,
        FEISHU_APP_SECRET: process.env.FEISHU_APP_SECRET,
        BITABLE_APP_TOKEN: process.env.BITABLE_APP_TOKEN,
        TABLE_SIGNUP_ID: process.env.TABLE_SIGNUP_ID,
        TABLE_CONFIG_ID: process.env.TABLE_CONFIG_ID,
        ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '888888',
        PORT: process.env.PORT || 3000,
    };
    console.log('✅ 已从环境变量加载配置');
} else {
    // 从 config.json 读取（本地开发）
    const CONFIG_PATH = path.join(__dirname, 'config.json');
    try {
        CFG = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        console.log('✅ 已从 config.json 加载配置');
    } catch (e) {
        console.error('❌ 读取 config.json 失败，请确保配置文件存在或设置环境变量');
        process.exit(1);
    }
}

const PORT = process.env.PORT || CFG.PORT || 3000;

// ====== Token 缂撳瓨 ======
let tokenCache = { token: '', expires: 0 };

function httpsRequest(url, options, body) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const opts = {
            hostname: u.hostname,
            port: 443,
            path: u.pathname + u.search,
            method: options.method || 'GET',
            headers: options.headers || {},
        };
        const req = https.request(opts, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch (e) { resolve(data); }
            });
        });
        req.on('error', reject);
        if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
        req.end();
    });
}

async function getTenantToken() {
    if (tokenCache.token && Date.now() < tokenCache.expires) return tokenCache.token;
    const data = await httpsRequest(
        'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
        { app_id: CFG.FEISHU_APP_ID, app_secret: CFG.FEISHU_APP_SECRET }
    );
    if (data.code !== 0) throw new Error('鑾峰彇椋炰功token澶辫触: ' + data.msg);
    tokenCache = { token: data.tenant_access_token, expires: Date.now() + 7000000 };
    return data.tenant_access_token;
}

// ====== 瀛楁瑙ｆ瀽 ======
function readField(val) {
    if (val === null || val === undefined) return '';
    if (typeof val === 'number') return val;
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) return val.map(seg => (seg && seg.text !== undefined) ? seg.text : '').join('');
    if (typeof val === 'object' && val.text !== undefined) return val.text;
    return String(val);
}
function readNum(val, def) {
    if (val === null || val === undefined) return def;
    if (typeof val === 'number') return val;
    const n = Number(readField(val));
    return isNaN(n) ? def : n;
}

// ====== 椋炰功澶氱淮琛ㄦ牸 API ======
const BASE = 'https://open.feishu.cn/open-apis/bitable/v1';

function buildFilter(conditions) {
    return {
        conjunction: 'and',
        conditions: conditions.map(c => ({
            field_name: c.field,
            operator: c.operator || 'is',
            value: c.value,
        })),
    };
}

async function searchRecords(token, tableId, filter) {
    let all = [], pageToken = '', hasMore = true;
    while (hasMore) {
        const body = { page_size: 100 };
        if (filter) body.filter = filter;
        if (pageToken) body.page_token = pageToken;
        const data = await httpsRequest(
            `${BASE}/apps/${CFG.BITABLE_APP_TOKEN}/tables/${tableId}/records/search`,
            { method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' } },
            body
        );
        if (data.code !== 0) {
            if (data.code === 1254043 || data.code === 1254607) return [];
            if (data.msg && data.msg.includes('no records')) return [];
            throw new Error('鏌ヨ澶辫触: ' + (data.msg || data.code));
        }
        all = all.concat(data.data?.items || []);
        pageToken = data.data?.page_token || '';
        hasMore = data.data?.has_more || false;
    }
    return all;
}

async function createRecord(token, tableId, fields) {
    const data = await httpsRequest(
        `${BASE}/apps/${CFG.BITABLE_APP_TOKEN}/tables/${tableId}/records`,
        { method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' } },
        { fields }
    );
    if (data.code !== 0) throw new Error('鍒涘缓澶辫触: ' + data.msg);
    return data.data;
}

async function updateRecord(token, tableId, recordId, fields) {
    const data = await httpsRequest(
        `${BASE}/apps/${CFG.BITABLE_APP_TOKEN}/tables/${tableId}/records/${recordId}`,
        { method: 'PUT', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' } },
        { fields }
    );
    if (data.code !== 0) throw new Error('鏇存柊澶辫触: ' + data.msg);
    return data.data;
}

async function deleteRecord(token, tableId, recordId) {
    const data = await httpsRequest(
        `${BASE}/apps/${CFG.BITABLE_APP_TOKEN}/tables/${tableId}/records/${recordId}`,
        { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } },
        null
    );
    if (data.code !== 0) throw new Error('鍒犻櫎澶辫触: ' + data.msg);
}

// ====== 涓氬姟閫昏緫 ======
async function getDutyData(month) {
    const token = await getTenantToken();
    const [year, mon] = month.split('-').map(Number);
    const saturdays = [];
    const d = new Date(year, mon - 1, 1);
    while (d.getMonth() === mon - 1) {
        if (d.getDay() === 6) saturdays.push(d.toISOString().split('T')[0]);
        d.setDate(d.getDate() + 1);
    }
    const mf = buildFilter([{ field: '鏈堜唤', value: [month] }]);
    const [signups, configs] = await Promise.all([
        searchRecords(token, CFG.TABLE_SIGNUP_ID, mf),
        searchRecords(token, CFG.TABLE_CONFIG_ID, mf),
    ]);
    const configMap = {};
    configs.forEach(r => { const dt = readField(r.fields['鏃ユ湡']); if (dt) configMap[dt] = readNum(r.fields['鍚嶉'], 6); });
    const data = {};
    saturdays.forEach(ds => { data[ds] = { slots: configMap[ds] || 6, signups: [] }; });
    signups.forEach(r => {
        const ds = readField(r.fields['鏃ユ湡']);
        if (data[ds]) data[ds].signups.push({ name: readField(r.fields['濮撳悕']), record_id: r.record_id, time: readField(r.fields['鎶ュ悕鏃堕棿']) });
    });
    return { month, saturdays, data };
}

async function doSignup(date, name) {
    const token = await getTenantToken();
    const month = date.substring(0, 7);
    const dateFilter = buildFilter([{ field: '鏃ユ湡', value: [date] }]);
    const existFilter = buildFilter([{ field: '鏃ユ湡', value: [date] }, { field: '濮撳悕', value: [name] }]);
    const [existing, allSignups, configs] = await Promise.all([
        searchRecords(token, CFG.TABLE_SIGNUP_ID, existFilter),
        searchRecords(token, CFG.TABLE_SIGNUP_ID, dateFilter),
        searchRecords(token, CFG.TABLE_CONFIG_ID, dateFilter),
    ]);
    if (existing.length > 0) throw new Error('浣犲凡鎶ュ悕璇ユ棩鏈?);
    const max = configs.length > 0 ? readNum(configs[0].fields['鍚嶉'], 6) : 6;
    if (allSignups.length >= max) throw new Error('鍚嶉宸叉弧');
    const now = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
    await createRecord(token, CFG.TABLE_SIGNUP_ID, { '鏃ユ湡': date, '濮撳悕': name, '鏈堜唤': month, '鎶ュ悕鏃堕棿': now });
    return { success: true };
}

async function doCancel(date, name, record_id) {
    const token = await getTenantToken();
    if (record_id && record_id !== 'pending') {
        try { await deleteRecord(token, CFG.TABLE_SIGNUP_ID, record_id); return { success: true }; } catch (e) {}
    }
    const records = await searchRecords(token, CFG.TABLE_SIGNUP_ID, buildFilter([{ field: '鏃ユ湡', value: [date] }, { field: '濮撳悕', value: [name] }]));
    if (records.length === 0) throw new Error('鏈壘鍒版姤鍚嶈褰?);
    await deleteRecord(token, CFG.TABLE_SIGNUP_ID, records[0].record_id);
    return { success: true };
}

async function setSlots(date, slots, password) {
    if (password !== (CFG.ADMIN_PASSWORD || '888888')) throw new Error('鏉冮檺涓嶈冻');
    const num = Number(slots);
    if (isNaN(num) || num < 1 || num > 30) throw new Error('鍚嶉闇€鍦?-30涔嬮棿');
    const token = await getTenantToken();
    const month = date.substring(0, 7);
    const existing = await searchRecords(token, CFG.TABLE_CONFIG_ID, buildFilter([{ field: '鏃ユ湡', value: [date] }]));
    if (existing.length > 0) {
        await updateRecord(token, CFG.TABLE_CONFIG_ID, existing[0].record_id, { '鍚嶉': num, '鏈堜唤': month });
    } else {
        await createRecord(token, CFG.TABLE_CONFIG_ID, { '鏃ユ湡': date, '鏈堜唤': month, '鍚嶉': num });
    }
    return { success: true, slots: num };
}

async function adminRemove(date, name, password, record_id) {
    if (password !== (CFG.ADMIN_PASSWORD || '888888')) throw new Error('鏉冮檺涓嶈冻');
    const token = await getTenantToken();
    if (record_id && record_id !== 'pending') {
        try { await deleteRecord(token, CFG.TABLE_SIGNUP_ID, record_id); return { success: true }; } catch (e) {}
    }
    const records = await searchRecords(token, CFG.TABLE_SIGNUP_ID, buildFilter([{ field: '鏃ユ湡', value: [date] }, { field: '濮撳悕', value: [name] }]));
    if (records.length === 0) throw new Error('鏈壘鍒拌褰?);
    await deleteRecord(token, CFG.TABLE_SIGNUP_ID, records[0].record_id);
    return { success: true };
}

// ====== HTTP 鏈嶅姟鍣?======
function parseBody(req) {
    return new Promise((resolve) => {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { resolve({}); } });
    });
}

function send(res, data, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(data));
}

function sendHtml(res, html) {
    res.writeHead(200, { 'Content-Type': 'text/html;charset=UTF-8' });
    res.end(html);
}

const server = http.createServer(async (req, res) => {
    // CORS
    if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
        res.end(); return;
    }

    const url = new URL(req.url, `http://localhost:${PORT}`);
    const p = url.pathname;

    try {
        if (p === '/' || p === '/index.html') return sendHtml(res, HTML);
        if (p === '/api/config') return send(res, { admin_password: CFG.ADMIN_PASSWORD || '888888' });
        if (p.startsWith('/api/duty/') && req.method === 'GET') return send(res, await getDutyData(p.replace('/api/duty/', '')));
        if (p === '/api/signup' && req.method === 'POST') { const b = await parseBody(req); return send(res, await doSignup(b.date, b.name)); }
        if (p === '/api/cancel' && req.method === 'POST') { const b = await parseBody(req); return send(res, await doCancel(b.date, b.name, b.record_id)); }
        if (p === '/api/admin/slots' && req.method === 'POST') { const b = await parseBody(req); return send(res, await setSlots(b.date, b.slots, b.password)); }
        if (p === '/api/admin/remove' && req.method === 'POST') { const b = await parseBody(req); return send(res, await adminRemove(b.date, b.name, b.password, b.record_id)); }
        send(res, { error: 'Not Found' }, 404);
    } catch (e) {
        send(res, { error: e.message || '鏈嶅姟鍣ㄩ敊璇? }, 500);
    }
});

// ====== 鑾峰彇灞€鍩熺綉IP ======
function getLocalIP() {
    const os = require('os');
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === 'IPv4' && !net.internal) return net.address;
        }
    }
    return '127.0.0.1';
}

server.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log('');
    console.log('鈺斺晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晽');
    console.log('鈺?        鍛ㄥ叚鍊肩彮鎶ュ悕绯荤粺 - 宸插惎鍔?                   鈺?);
    console.log('鈺犫晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨暎');
    console.log(`鈺? 鏈満璁块棶: http://localhost:${PORT}`);
    console.log(`鈺? 灞€鍩熺綉:   http://${ip}:${PORT}`);
    console.log('鈺?                                                     鈺?);
    console.log('鈺? 鎶婁笂闈㈢殑灞€鍩熺綉鍦板潃鍙戝埌椋炰功缇ら噷锛屽悓浜嬬洿鎺ョ偣鍑诲嵆鍙娇鐢? 鈺?);
    console.log('鈺氣晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨晲鈺愨暆');
    console.log('');
});

// ====== 鍓嶇 HTML ======
const HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>鍛ㄥ叚鍊肩彮鎶ュ悕</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;background:linear-gradient(135deg,#e8f4fd 0%,#f0f0ff 100%);min-height:100vh;padding:20px}
.container{max-width:900px;margin:0 auto}
.header{background:#fff;border-radius:16px;padding:24px 32px;margin-bottom:20px;box-shadow:0 2px 12px rgba(0,0,0,.06);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px}
.header h1{font-size:24px;color:#1a1a2e;font-weight:700}
.month-switcher{display:flex;align-items:center;gap:10px}
.month-switcher button{width:34px;height:34px;border-radius:8px;border:1.5px solid #e0e0e0;background:#fff;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .2s;color:#555}
.month-switcher button:hover{border-color:#4a6cf7;color:#4a6cf7;background:#f5f8ff}
.month-switcher .month-label{font-size:17px;font-weight:700;color:#4a6cf7;min-width:100px;text-align:center}
.month-switcher .btn-today{width:auto;padding:0 12px;font-size:12px;color:#4a6cf7;border-color:#4a6cf7}
.month-switcher .btn-today.hidden{display:none}
.user-bar{background:#fff;border-radius:12px;padding:16px 24px;margin-bottom:20px;box-shadow:0 2px 12px rgba(0,0,0,.06);display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.user-bar label{font-size:14px;color:#333;font-weight:500}
.user-bar input{flex:1;min-width:120px;max-width:180px;padding:8px 14px;border:1.5px solid #e0e0e0;border-radius:8px;font-size:14px;outline:none;transition:border-color .2s}
.user-bar input:focus{border-color:#4a6cf7}
.user-bar .btn-login{padding:8px 20px;background:#4a6cf7;color:#fff;border:none;border-radius:8px;font-size:14px;cursor:pointer}
.user-bar .btn-login:hover{background:#3a5ce5}
.user-bar .btn-admin-login{padding:8px 16px;background:#fff;color:#e65100;border:1.5px solid #ffcc80;border-radius:8px;font-size:13px;cursor:pointer}
.user-bar .btn-admin-login:hover{background:#fff3e0}
.avatar-small{width:32px;height:32px;border-radius:50%;background:#4a6cf7;color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:600}
.avatar-small.admin-avatar{background:linear-gradient(135deg,#e65100,#ff8f00)}
.badge-role{padding:3px 8px;border-radius:4px;font-size:11px;font-weight:600}
.badge-role.admin{background:#fff3e0;color:#e65100}
.badge-role.user{background:#e8f5e9;color:#2e7d32}
.btn-logout{margin-left:auto;padding:6px 14px;background:#f0f0f0;color:#666;border:none;border-radius:6px;font-size:12px;cursor:pointer}
.stats-bar{background:#fff;border-radius:12px;padding:16px 24px;margin-bottom:20px;box-shadow:0 2px 12px rgba(0,0,0,.06);display:flex;gap:24px;flex-wrap:wrap}
.stat-item{display:flex;align-items:center;gap:8px}
.stat-dot{width:10px;height:10px;border-radius:50%}
.stat-dot.c1{background:#4a6cf7}.stat-dot.c2{background:#764ba2}.stat-dot.c3{background:#66bb6a}
.stat-item span{font-size:13px;color:#555}.stat-item strong{color:#1a1a2e}
.duty-card{background:#fff;border-radius:16px;padding:24px;margin-bottom:16px;box-shadow:0 2px 12px rgba(0,0,0,.06);transition:transform .2s}
.duty-card:hover{transform:translateY(-2px);box-shadow:0 4px 20px rgba(0,0,0,.1)}
.card-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;padding-bottom:12px;border-bottom:2px solid #f0f4ff;flex-wrap:wrap;gap:8px}
.date-title{font-size:18px;font-weight:700;color:#1a1a2e}
.date-title .weekday{color:#4a6cf7;margin-left:8px;font-size:14px;font-weight:500}
.today-mark{background:#4a6cf7;color:#fff;padding:2px 8px;border-radius:4px;font-size:11px;margin-left:8px}
.status-badge{padding:4px 12px;border-radius:20px;font-size:12px;font-weight:500}
.status-badge.available{background:#e8f5e9;color:#2e7d32}
.status-badge.full{background:#fce4ec;color:#c62828}
.status-badge.past{background:#f5f5f5;color:#999}
.slot-adjuster{display:none;align-items:center;gap:6px;background:#f8f9fd;padding:4px 10px;border-radius:8px;margin-left:8px}
.slot-adjuster.show{display:flex}
.slot-adjuster button{width:26px;height:26px;border-radius:50%;border:1.5px solid #ddd;background:#fff;font-size:15px;cursor:pointer;display:flex;align-items:center;justify-content:center}
.slot-adjuster button:hover{border-color:#4a6cf7;color:#4a6cf7}
.slot-adjuster span{font-size:13px;color:#555;min-width:50px;text-align:center;font-weight:500}
.slots-grid{display:flex;flex-wrap:wrap;gap:16px;padding:8px 0}
.slot-item{display:flex;flex-direction:column;align-items:center;gap:6px;cursor:pointer;transition:transform .2s;width:80px}
.slot-item:hover{transform:scale(1.05)}
.slot-item.disabled{cursor:default;opacity:.5}.slot-item.disabled:hover{transform:none}
.slot-item .avatar{width:56px;height:56px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:20px;transition:all .3s;position:relative}
.slot-item .avatar.empty{background:#f5f7ff;border:2.5px dashed #c5d0f7;color:#a0b0e8}
.slot-item .avatar.empty:hover{background:#eaf0ff;border-color:#4a6cf7;color:#4a6cf7}
.slot-item .avatar.filled{color:#fff;border:3px solid #e8e0ff;font-size:18px;font-weight:600}
.slot-item .avatar.filled.self{border-color:#b3d4ff}
.slot-item .avatar.past-empty{background:#f9f9f9;border:2px dashed #e0e0e0;color:#ccc}
.slot-item .name{font-size:11px;color:#666;text-align:center;max-width:70px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.slot-item .name.empty-name{color:#aaa}
.slot-item .name.self-name{color:#4a6cf7;font-weight:600}
.cancel-mark{position:absolute;top:-4px;right:-4px;width:20px;height:20px;background:#ff4757;color:#fff;border-radius:50%;font-size:12px;display:none;align-items:center;justify-content:center;border:2px solid #fff;font-weight:bold}
.slot-item:hover .cancel-mark.can-cancel{display:flex}
.toast{position:fixed;top:20px;left:50%;transform:translateX(-50%) translateY(-100px);background:#333;color:#fff;padding:12px 24px;border-radius:8px;font-size:14px;z-index:1000;transition:transform .3s ease;box-shadow:0 4px 12px rgba(0,0,0,.15)}
.toast.show{transform:translateX(-50%) translateY(0)}
.toast.success{background:#2e7d32}.toast.error{background:#c62828}.toast.warning{background:#e65100}
.modal-overlay{display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:999;align-items:center;justify-content:center}
.modal-overlay.show{display:flex}
.modal{background:#fff;border-radius:16px;padding:32px;max-width:400px;width:90%;text-align:center}
.modal h3{margin-bottom:16px;color:#1a1a2e}.modal p{color:#666;margin-bottom:24px;font-size:14px;line-height:1.6}
.modal-buttons{display:flex;gap:12px;justify-content:center}
.modal-buttons button{padding:10px 24px;border-radius:8px;font-size:14px;cursor:pointer;border:none}
.modal-buttons .btn-confirm{background:#4a6cf7;color:#fff}
.modal-buttons .btn-danger{background:#ff4757;color:#fff}
.modal-buttons .btn-cancel{background:#f0f0f0;color:#666}
.modal-buttons button:hover{opacity:.85}
.footer-note{text-align:center;padding:20px;color:#999;font-size:12px;line-height:1.8}
.loading-box{text-align:center;padding:50px;color:#888}
.spinner{width:32px;height:32px;border:3px solid #e8ecf4;border-top-color:#4a6cf7;border-radius:50%;animation:spin .8s linear infinite;margin:0 auto 12px}
@keyframes spin{to{transform:rotate(360deg)}}
.color-0{background:linear-gradient(135deg,#667eea,#764ba2)!important}
.color-1{background:linear-gradient(135deg,#f093fb,#f5576c)!important}
.color-2{background:linear-gradient(135deg,#4facfe,#00f2fe)!important}
.color-3{background:linear-gradient(135deg,#43e97b,#38f9d7)!important}
.color-4{background:linear-gradient(135deg,#fa709a,#fee140)!important}
.color-5{background:linear-gradient(135deg,#a18cd1,#fbc2eb)!important}
.color-6{background:linear-gradient(135deg,#fccb90,#d57eeb)!important}
.color-7{background:linear-gradient(135deg,#e0c3fc,#8ec5fc)!important}
@media(max-width:600px){body{padding:12px}.header{flex-direction:column;gap:12px;text-align:center;padding:20px}.header h1{font-size:20px}.slots-grid{gap:12px;justify-content:center}.slot-item{width:68px}.slot-item .avatar{width:48px;height:48px;font-size:16px}.user-bar{flex-direction:column;align-items:stretch}}
</style>
</head>
<body>
<div class="container">
<div class="header"><h1>鍛ㄥ叚鍊肩彮鎶ュ悕</h1><div class="month-switcher"><button onclick="changeMonth(-1)">鈥?/button><span class="month-label" id="monthLabel"></span><button onclick="changeMonth(1)">鈥?/button><button class="btn-today hidden" id="btnToday" onclick="goToday()">鍥炴湰鏈?/button></div></div>
<div class="user-bar"><div id="loginArea" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;width:100%"><label>濮撳悕锛?/label><input type="text" id="nameInput" placeholder="杈撳叆浣犵殑鏄电О" maxlength="8" onkeydown="if(event.key==='Enter')loginAsUser()"><button class="btn-login" onclick="loginAsUser()">杩涘叆鎶ュ悕</button><button class="btn-admin-login" onclick="loginAsAdmin()">绠＄悊鍛樼櫥褰?/button></div><div id="loggedArea" style="display:none;width:100%"><div style="display:flex;align-items:center;gap:12px;width:100%;flex-wrap:wrap"><div style="display:flex;align-items:center;gap:8px"><div class="avatar-small" id="userAvatar"></div><span style="font-weight:600;color:#1a1a2e" id="userName"></span></div><span class="badge-role" id="roleBadge"></span><button class="btn-logout" onclick="logout()">閫€鍑?/button></div></div></div>
<div class="stats-bar"><div class="stat-item"><div class="stat-dot c1"></div><span>鎬诲悕棰濓細<strong id="statTotal">0</strong></span></div><div class="stat-item"><div class="stat-dot c2"></div><span>宸叉姤鍚嶏細<strong id="statFilled">0</strong></span></div><div class="stat-item"><div class="stat-dot c3"></div><span>鍓╀綑锛?strong id="statRemaining">0</strong></span></div></div>
<div id="dutyList"></div>
<div class="footer-note" id="footerNote">璇峰厛鐧诲綍鍚庤繘琛屾搷浣?/div>
</div>
<div class="toast" id="toast"></div>
<div class="modal-overlay" id="modalOverlay"><div class="modal"><h3 id="modalTitle">纭</h3><p id="modalMsg"></p><div class="modal-buttons" id="modalButtons"></div></div></div>
<script>
const API='';
let USER=null,IS_ADMIN=false,ADMIN_PWD='';
let YEAR=new Date().getFullYear(),MONTH=new Date().getMonth()+1;
let SATURDAYS=[],DUTY_DATA=null,LOADING=false;

async function api(method,path,body){const opts={method,headers:{'Content-Type':'application/json'}};if(body)opts.body=JSON.stringify(body);const res=await fetch(API+path,opts);const data=await res.json();if(!res.ok)throw new Error(data.error||'璇锋眰澶辫触');return data}
function toast(msg,type=''){const t=document.getElementById('toast');t.textContent=msg;t.className='toast show '+type;setTimeout(()=>t.className='toast',2800)}
let modalCb=null;
function showModal(t,m,btn,danger,cb){document.getElementById('modalTitle').textContent=t;document.getElementById('modalMsg').textContent=m;document.getElementById('modalButtons').innerHTML='<button class="btn-cancel" onclick="closeModal()">鍙栨秷</button><button class="'+(danger?'btn-danger':'btn-confirm')+'" onclick="doModal()">'+btn+'</button>';document.getElementById('modalOverlay').classList.add('show');modalCb=cb}
function closeModal(){document.getElementById('modalOverlay').classList.remove('show');modalCb=null}
function doModal(){if(modalCb)modalCb();closeModal()}

function colorCls(s){let h=0;for(let i=0;i<(s||'').length;i++)h=s.charCodeAt(i)+((h<<5)-h);return'color-'+(Math.abs(h)%8)}
function mStr(){return YEAR+'-'+String(MONTH).padStart(2,'0')}
function todayStr(){return new Date().toISOString().split('T')[0]}
function isPast(d){return d<todayStr()}
function isToday(d){return d===todayStr()}
function isCurMonth(){return YEAR===new Date().getFullYear()&&MONTH===new Date().getMonth()+1}

function loginAsUser(){const name=document.getElementById('nameInput').value.trim();if(!name){toast('璇疯緭鍏ュ鍚?,'warning');return}USER=name;IS_ADMIN=false;ADMIN_PWD='';localStorage.setItem('duty_user',name);localStorage.setItem('duty_role','user');updateUserBar();loadData();toast('娆㈣繋锛?+name+'锛?,'success')}
function loginAsAdmin(){const pwd=prompt('璇疯緭鍏ョ鐞嗗憳瀵嗙爜锛?);if(pwd===null)return;if(pwd!==(window._adminPwd||'888888')){toast('瀵嗙爜閿欒','error');return}let name=document.getElementById('nameInput').value.trim();if(!name){name=prompt('楠岃瘉閫氳繃锛佽杈撳叆绠＄悊鍛樺鍚嶏細');if(!name||!name.trim()){toast('濮撳悕涓嶈兘涓虹┖','error');return}name=name.trim()}USER=name;IS_ADMIN=true;ADMIN_PWD=pwd;localStorage.setItem('duty_user',name);localStorage.setItem('duty_role','admin');localStorage.setItem('duty_pwd',pwd);updateUserBar();loadData();toast('娆㈣繋锛岀鐞嗗憳 '+name+'锛?,'success')}
function logout(){USER=null;IS_ADMIN=false;ADMIN_PWD='';localStorage.removeItem('duty_user');localStorage.removeItem('duty_role');localStorage.removeItem('duty_pwd');updateUserBar();render()}
function updateUserBar(){const la=document.getElementById('loginArea'),lg=document.getElementById('loggedArea');if(USER){la.style.display='none';lg.style.display='block';const av=document.getElementById('userAvatar');av.textContent=USER.charAt(0);av.className='avatar-small'+(IS_ADMIN?' admin-avatar':'');document.getElementById('userName').textContent=USER;const b=document.getElementById('roleBadge');b.textContent=IS_ADMIN?'绠＄悊鍛?:'鏅€氱敤鎴?;b.className='badge-role '+(IS_ADMIN?'admin':'user');document.getElementById('footerNote').innerHTML=IS_ADMIN?'绠＄悊鍛橈細鍙皟鏁村悕棰?路 绉婚櫎浠栦汉 路 涔熷彲鑷繁鎶ュ悕':'鐐瑰嚮绌轰綅鎶ュ悕 路 鐐瑰嚮鑷繁澶村儚鍙栨秷'}else{la.style.display='flex';lg.style.display='none';document.getElementById('footerNote').innerHTML='璇峰厛鐧诲綍鍚庤繘琛屾搷浣?}}

function changeMonth(d){MONTH+=d;if(MONTH>12){MONTH=1;YEAR++}if(MONTH<1){MONTH=12;YEAR--}loadData()}
function goToday(){YEAR=new Date().getFullYear();MONTH=new Date().getMonth()+1;loadData()}
function updateMonthDisplay(){document.getElementById('monthLabel').textContent=YEAR+'骞?+MONTH+'鏈?;document.getElementById('btnToday').classList.toggle('hidden',isCurMonth())}

async function loadData(){LOADING=true;updateMonthDisplay();render();try{const d=await api('GET','/api/duty/'+mStr());SATURDAYS=d.saturdays;DUTY_DATA=d.data}catch(e){toast('鍔犺浇澶辫触: '+e.message,'error');SATURDAYS=[];DUTY_DATA={}}LOADING=false;render()}

async function signup(date){
    if(!USER){toast('璇峰厛鐧诲綍','warning');return}
    if(isPast(date)&&!IS_ADMIN){toast('璇ユ棩鏈熷凡杩?,'warning');return}
    const d=DUTY_DATA[date];if(!d)return;
    if(d.signups.length>=d.slots){toast('鍚嶉宸叉弧','warning');return}
    if(d.signups.some(s=>s.name===USER)){toast('浣犲凡鎶ュ悕璇ユ棩鏈?,'warning');return}
    d.signups.push({name:USER,record_id:'pending',time:'鍒氬垰'});render();toast('鎶ュ悕鎴愬姛锛?,'success');
    try{await api('POST','/api/signup',{date,name:USER})}catch(e){d.signups=d.signups.filter(s=>!(s.name===USER&&s.record_id==='pending'));render();toast('鎶ュ悕澶辫触: '+e.message,'error');return}
    silentRefresh();
}
function cancelSelf(date){
    const dto=new Date(date);
    showModal('鍙栨秷鎶ュ悕','纭畾鍙栨秷 '+(dto.getMonth()+1)+'鏈?+dto.getDate()+'鏃?鐨勫€肩彮鍚楋紵','纭畾鍙栨秷',true,async()=>{
        const d=DUTY_DATA[date];if(!d)return;
        const myRec=d.signups.find(s=>s.name===USER);const rid=myRec?myRec.record_id:'';
        const backup=d.signups.slice();d.signups=d.signups.filter(s=>s.name!==USER);render();toast('宸插彇娑?,'success');
        try{await api('POST','/api/cancel',{date,name:USER,record_id:rid})}catch(e){d.signups=backup;render();toast('鍙栨秷澶辫触: '+e.message,'error');return}
        silentRefresh();
    });
}
function adminRemove(date,name,recordId){
    const dto=new Date(date);
    showModal('绉婚櫎鎶ュ悕','纭畾灏嗐€?+name+'銆嶄粠 '+(dto.getMonth()+1)+'鏈?+dto.getDate()+'鏃?鍊肩彮涓Щ闄わ紵','纭畾绉婚櫎',true,async()=>{
        const d=DUTY_DATA[date];if(!d)return;
        const backup=d.signups.slice();d.signups=d.signups.filter(s=>s.name!==name);render();toast('宸茬Щ闄?'+name,'success');
        try{await api('POST','/api/admin/remove',{date,name,password:ADMIN_PWD,record_id:recordId})}catch(e){d.signups=backup;render();toast('绉婚櫎澶辫触: '+e.message,'error');return}
        silentRefresh();
    });
}
async function adjustSlots(date,delta){
    const cur=DUTY_DATA[date]?.slots||6;const ns=cur+delta;
    if(ns<1){toast('鏈€灏?涓?,'warning');return}if(ns>20){toast('鏈€澶?0涓?,'warning');return}
    if(ns<(DUTY_DATA[date]?.signups?.length||0)){toast('涓嶈兘灏戜簬宸叉姤鍚嶄汉鏁?,'warning');return}
    const old=DUTY_DATA[date].slots;DUTY_DATA[date].slots=ns;render();
    try{await api('POST','/api/admin/slots',{date,slots:ns,password:ADMIN_PWD});toast('鍚嶉宸茶皟鏁翠负 '+ns,'success');silentRefresh()}catch(e){DUTY_DATA[date].slots=old;render();toast('璋冩暣澶辫触: '+e.message,'error')}
}
async function silentRefresh(){try{const d=await api('GET','/api/duty/'+mStr());SATURDAYS=d.saturdays;DUTY_DATA=d.data;render()}catch(e){}}

function handleSlotClick(date,idx){if(!USER){toast('璇峰厛鐧诲綍','warning');return}const d=DUTY_DATA[date];if(!d)return;const s=d.signups[idx];if(s){if(s.name===USER)return cancelSelf(date);if(IS_ADMIN)return adminRemove(date,s.name,s.record_id);return}signup(date)}

function render(){
    const list=document.getElementById('dutyList');
    if(LOADING){list.innerHTML='<div class="loading-box"><div class="spinner"></div>鍔犺浇涓?..</div>';return}
    if(!DUTY_DATA){list.innerHTML='';return}
    let html='',totalS=0,totalF=0;
    SATURDAYS.forEach(date=>{
        const d=DUTY_DATA[date];if(!d)return;
        const past=isPast(date),today=isToday(date),filled=d.signups.length,remain=d.slots-filled;
        totalS+=d.slots;totalF+=filled;
        let sc='available',st='鍓╀綑 '+remain+' 鍚嶉';
        if(past){sc='past';st='宸茬粨鏉?}else if(remain<=0){sc='full';st='宸叉弧鍛?}
        const dto=new Date(date),dayN=dto.getDate(),monN=dto.getMonth()+1;
        let adj='';if(IS_ADMIN)adj='<div class="slot-adjuster show"><button onclick="adjustSlots(\\''+date+'\\',-1)">鈭?/button><span>'+d.slots+' 鍚嶉</span><button onclick="adjustSlots(\\''+date+'\\',1)">+</button></div>';
        html+='<div class="duty-card"><div class="card-header"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="date-title">'+monN+'鏈?+dayN+'鏃?span class="weekday">鍛ㄥ叚</span>'+(today?'<span class="today-mark">浠婂ぉ</span>':'')+'</span><span class="status-badge '+sc+'">'+st+'</span>'+adj+'</div></div><div class="slots-grid">';
        for(let i=0;i<d.slots;i++){
            const s=d.signups[i]||null;
            if(s){const self=s.name===USER,canC=self||IS_ADMIN,cc=colorCls(s.name);html+='<div class="slot-item" onclick="handleSlotClick(\\''+date+'\\','+i+')"><div class="avatar filled '+(self?'self ':'')+cc+'">'+s.name.charAt(0)+'<span class="cancel-mark '+(canC?'can-cancel':'')+'">脳</span></div><span class="name '+(self?'self-name':'')+'">'+s.name+'</span></div>'}
            else{const dis=past&&!IS_ADMIN;html+='<div class="slot-item '+(dis?'disabled':'')+'" onclick="'+(dis?'':"handleSlotClick('"+date+"',"+i+")")+'"><div class="avatar '+(past?'past-empty':'empty')+'">+</div><span class="name empty-name">'+(past?'鈥?:'绌轰綅')+'</span></div>'}
        }
        html+='</div></div>';
    });
    if(!SATURDAYS.length)html='<div style="text-align:center;padding:40px;color:#999">璇ユ湀娌℃湁鍛ㄥ叚</div>';
    list.innerHTML=html;
    document.getElementById('statTotal').textContent=totalS;
    document.getElementById('statFilled').textContent=totalF;
    document.getElementById('statRemaining').textContent=totalS-totalF;
}

async function init(){try{const c=await api('GET','/api/config');window._adminPwd=c.admin_password||'888888'}catch(e){window._adminPwd='888888'}const su=localStorage.getItem('duty_user'),sr=localStorage.getItem('duty_role'),sp=localStorage.getItem('duty_pwd');if(su){USER=su;IS_ADMIN=sr==='admin';ADMIN_PWD=sp||''}updateUserBar();updateMonthDisplay();if(USER)loadData();else render()}
init();
</script>
</body>
</html>`;


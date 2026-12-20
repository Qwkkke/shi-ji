/* 食纪 · 应用逻辑 */
(function () {
  'use strict';

  var E = window.Engine;
  var FOODS = window.FOODS || [];
  var CATS = window.FOOD_CATS || [];
  var BY_ID = window.FOOD_BY_ID || {};
  var RECIPES = window.RECIPES || [];
  var RECIPE_CATS = window.RECIPE_CATS || [];
  var RECIPE_BY_ID = window.RECIPE_BY_ID || {};

  var KEY = 'shiji.state.v2';
  var DIET_AI_STORAGE_KEY = 'shiji.deepseek.key';
  var MEALS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
  var WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  var CHANGELOG = [
    { v: '2.6', d: '2026-12', items: ['首页按薄荷健康的信息结构重排', '搜索条 + 还能吃多少 + 周状态分', '四宫格（饮食/步数/体重/训练）'] },
    { v: '2.5', d: '2026-12', items: ['新增首页统计看板', '28 天热力图', '去掉水中走路'] },
    { v: '2.4', d: '2026-12', items: ['训练改成轮换制，不按星期排', '普拉提为主、臀腿优先', '家常菜微调建议', '28 天数据自动校准病情假设', '依据与证据页（标注经验值）'] },
    { v: '2.3', d: '2026-12', items: ['诊断与医嘱：禁忌动作自动剔除', '助手读取医嘱', '复诊提醒'] },
    { v: '2.2', d: '2026-12', items: ['训练页：每周安排 + B 站跟练视频', '离线数据助手', '大模型问答（可配接口）', '《中国食物成分表》1572 条食材'] },
    { v: '2.0', d: '2026-12', items: ['每日评分与营养红绿灯', '食物库 + 份量快捷添加', '体重/步数/疼痛/肿胀联动', '每周自适应调整目标', '数据导出与备份'] },
    { v: '1.0', d: '2026-12', items: ['首个版本'] }
  ];

  // OpenAI 兼容接口预设（端点可能被 CORS 拦截，用「测试连接」验证）
  var AI_PRESETS = {
    proxy: { label: '自建中转（Cloudflare Worker，推荐手机用）', endpoint: 'https://your-worker.workers.dev/v1/chat', model: 'deepseek-chat' },
    deepseek: { label: 'DeepSeek（直连，可能被跨域拦）', endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat' },
    zhipu: { label: '智谱 GLM（有免费额度）', endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-4-flash' },
    qwen: { label: '通义千问', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-plus' },
    openai: { label: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
    openrouter: { label: 'OpenRouter（跨域友好）', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini' }
  };

  // 医生的禁忌与建议：优先级高于 App 的默认规则
  var FORBID = {
    deepFlexion: '深蹲 / 深屈膝',
    impact: '跑跳 / 冲击',
    spinalLoad: '弯腰负重',
    extension: '腰椎过伸 / 塌腰',
    twist: '扭转躯干',
    stairs: '爬楼 / 爬山',
    kneel: '跪姿',
    standing: '长时间站立'
  };
  var RECOMMEND = {
    aqua: '游泳 / 水中运动',
    bike: '骑车',
    walk: '平地散步',
    core: '核心训练',
    strength: '轻力量训练'
  };

  var state = boot();
  var ui = {
    tab: 'home', date: E.today(), meal: 'breakfast', search: '', cat: '全部',
    recipeCatalog: false, picked: null, pickedG: 100, installEvent: null,
    dietAi: { loading: false, result: '', error: '' }, dietAiSeq: 0
  };

  // ── 基础工具 ────────────────────────────────────────────
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Math.round(n).toLocaleString('zh-CN'); }
  function readDietAiKey() {
    try { return (localStorage.getItem(DIET_AI_STORAGE_KEY) || '').trim(); }
    catch (e) { return ''; }
  }
  function writeDietAiKey(value) {
    try { localStorage.setItem(DIET_AI_STORAGE_KEY, String(value || '').trim()); return true; }
    catch (e) { return false; }
  }
  function removeDietAiKey() {
    try { localStorage.removeItem(DIET_AI_STORAGE_KEY); return true; }
    catch (e) { return false; }
  }
  function cnDate(s) {
    var d = E.parseDay(s);
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + WEEK[d.getDay()];
  }
  function getFood(id) {
    if (BY_ID[id]) return BY_ID[id];
    if (RECIPE_BY_ID[id]) return recipeToFood(RECIPE_BY_ID[id]);
    var c = (state.customFoods || []).filter(function (f) { return f.id === id; })[0];
    if (c) return c;
    if (typeof id === 'string' && id.charAt(0) === 'r') {
      var r = (state.recipes || []).filter(function (x) { return x.id === id; })[0];
      if (r) return recipeToFood(r);
    }
    return null;
  }

  // ── 我的菜：用食材配方算出每 100g 营养 ──────────────────
  function computeRecipe(items) {
    var t = { kcal: 0, p: 0, c: 0, f: 0, fiber: 0, g: 0 };
    items.forEach(function (it) {
      var f = getFood(it.id);
      if (!f) return;
      var k = (it.g || 0) / 100;
      t.g += it.g || 0;
      t.kcal += f.kcal * k; t.p += f.p * k; t.c += f.c * k;
      t.f += f.f * k; t.fiber += (f.fiber || 0) * k;
    });
    var d = t.g > 0 ? 100 / t.g : 0;
    return {
      totalG: Math.round(t.g),
      sum: { kcal: Math.round(t.kcal), p: +t.p.toFixed(1), c: +t.c.toFixed(1), f: +t.f.toFixed(1) },
      per100: {
        kcal: Math.round(t.kcal * d), p: +(t.p * d).toFixed(1),
        c: +(t.c * d).toFixed(1), f: +(t.f * d).toFixed(1), fiber: +(t.fiber * d).toFixed(1)
      }
    };
  }

  function recipeToFood(r) {
    var p = r.per100 || { kcal: 0, p: 0, c: 0, f: 0, fiber: 0 };
    return {
      id: r.id, name: r.name, cat: '菜品',
      kcal: p.kcal, p: p.p, c: p.c, f: p.f, fiber: p.fiber || 0,
      portions: [{ label: '一份', g: r.totalG || 100 }]
    };
  }

  function recipeListHtml() {
    var rs = state.recipes || [];
    if (!rs.length) {
      return '<div class="empty">还没有自己的菜。把你常做的菜录一次——只需食材和大概用量，热量程序来算。</div>' +
        '<button class="btn btn-ghost" style="margin-top:10px" data-act="new-recipe">+ 新建菜谱</button>';
    }
    return rs.map(function (r) {
      var whole = Math.round((r.per100.kcal || 0) * (r.totalG || 0) / 100);
      return '<div class="food-item"><div class="fi"><b>' + esc(r.name) + '</b>' +
        '<span>整份 ' + (r.totalG || 0) + 'g · 约 ' + whole + ' kcal · 蛋白 ' + (r.per100.p || 0) + 'g</span></div>' +
        '<button class="add" data-act="pick" data-id="' + r.id + '">+</button>' +
        '<button class="add" data-act="edit-recipe" data-id="' + r.id + '" style="background:#f1f5f2;color:#c2cec8">✎</button></div>';
    }).join('') + '<button class="btn btn-ghost" style="margin-top:12px" data-act="new-recipe">+ 新建菜谱</button>';
  }

  // ── 拍照识别 ────────────────────────────────────────────
  function openPhotoPicker(meal) {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.setAttribute('capture', 'environment');
    inp.onchange = function () {
      if (inp.files && inp.files[0]) handlePhoto(inp.files[0], meal);
    };
    inp.click();
  }

  function compressImage(file, max, cb) {
    try {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        cb(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = function () { cb(null); };
      img.src = url;
    } catch (e) {
      cb(null);
    }
  }

  function handlePhoto(file, meal) {
    ui.photoMeal = meal;
    compressImage(file, 760, function (dataUrl) {
      if (!dataUrl) { toast('图片读取失败'); return; }
      ui.photo = dataUrl;
      if (!aiOn()) {
        openSheet(
          '<div class="sheet-h"><h3>拍照识别</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>' +
          '<div class="sheet-b">' +
          '<div class="photo-thumb"><img src="' + dataUrl + '" alt="照片"></div>' +
          '<div class="notice" style="margin-top:12px">拍照识别需要先配置 AI 接口（我的 → 大模型问答）。' +
          '不配也能用：直接从「我的菜谱」里选这道菜，热量一样自动算。</div>' +
          '</div><div class="sheet-f">' +
          '<button class="btn btn-line" data-act="open-recipes" style="flex:1">从我的菜谱里选</button></div>'
        );
        return;
      }
      toast('正在识别…');
      visionLookup(dataUrl).then(function (dish) {
        openRecognizeResult(dish, matchDish(dish), dataUrl);
      }).catch(function (e) {
        openSheet(
          '<div class="sheet-h"><h3>识别失败</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>' +
          '<div class="sheet-b"><div class="photo-thumb"><img src="' + dataUrl + '" alt="照片"></div>' +
          '<div class="notice red" style="margin-top:12px">' + esc(e.message) +
          '<br>可以直接从「我的菜谱」里选，不用重拍。</div></div>' +
          '<div class="sheet-f"><button class="btn btn-line" data-act="open-recipes" style="flex:1">从我的菜谱里选</button></div>'
        );
      });
    });
  }

  function visionLookup(dataUrl) {
    return new Promise(function (resolve, reject) {
      var ai = state.ai || {};
      if (!ai.endpoint || !ai.key) { reject(new Error('未配置接口')); return; }
      fetch(ai.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ai.key },
        body: JSON.stringify({
          model: ai.model || 'glm-4v-flash',
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: '识别图片里的中式家常菜，只输出 JSON，不要解释：{"dish":"菜名"}' },
              { type: 'image_url', image_url: { url: dataUrl } }
            ]
          }],
          temperature: 0.1,
          max_tokens: 100
        })
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!c) throw new Error('返回格式不对');
        var m = String(c).match(/\{[\s\S]*\}/);
        var dish = '';
        try { dish = JSON.parse(m ? m[0] : c).dish || ''; } catch (e) { dish = String(c).trim().slice(0, 20); }
        if (!dish) throw new Error('没认出菜名');
        resolve(dish);
      }).catch(function (e) {
        reject(new Error(e.message === 'Failed to fetch' ? '网络或跨域被拦截' : e.message));
      });
    });
  }

  /** 在「我的菜谱」和食物库里找这道菜 */
  function matchDish(name) {
    var n = String(name || '').trim();
    if (!n) return { type: 'none' };
    var rs = state.recipes || [];
    for (var i = 0; i < rs.length; i++) {
      var rn = rs[i].name;
      if (rn === n || rn.indexOf(n) >= 0 || n.indexOf(rn) >= 0) return { type: 'recipe', item: rs[i] };
    }
    for (var j = 0; j < FOODS.length; j++) {
      var fn = FOODS[j].name;
      if (fn === n || fn.indexOf(n) >= 0) return { type: 'food', item: FOODS[j] };
    }
    return { type: 'none' };
  }

  function openRecognizeResult(dish, m, dataUrl) {
    var h = '<div class="sheet-h"><h3>识别结果</h3><button class="icon-btn" data-act="close-sheet">✕</button></div><div class="sheet-b">';
    if (dataUrl) h += '<div class="photo-thumb"><img src="' + dataUrl + '" alt="照片"></div>';
    h += '<div class="rec-title">' + esc(dish) + '</div>';

    if (m.type === 'recipe') {
      var whole = Math.round((m.item.per100.kcal || 0) * (m.item.totalG || 0) / 100);
      h += '<span class="badge-done">✓ 已在我的菜谱</span>' +
        '<div class="notice green" style="margin-top:10px">整份约 <b>' + whole + ' kcal</b>，蛋白 ' + (m.item.per100.p || 0) +
        'g。这是你自己录过的配方，热量最准。</div>';
    } else if (m.type === 'food') {
      h += '<span class="badge-lib">食物库</span>' +
        '<div class="notice" style="margin-top:10px">「' + esc(m.item.name) + '」每 100g 约 ' + m.item.kcal +
        ' kcal，蛋白 ' + m.item.p + 'g。按重量记更准。</div>';
    } else {
      h += '<span class="badge-new">未收录</span>' +
        '<div class="notice" style="margin-top:10px">这道菜还没录过。建议加进「我的菜谱」——只要填食材和大概用量，以后拍照就能直接匹配，不用再估。</div>';
    }
    h += '</div><div class="sheet-f">';
    if (m.type === 'recipe') {
      h += '<button class="btn" data-act="pick" data-id="' + m.item.id + '" style="flex:1">记一份</button>';
    } else if (m.type === 'food') {
      h += '<button class="btn" data-act="pick" data-id="' + m.item.id + '" style="flex:1">选份量</button>';
    } else {
      h += '<button class="btn" data-act="new-recipe-named" data-name="' + esc(dish) + '" style="flex:1">加进我的菜谱</button>';
    }
    h += '</div>';
    openSheet(h);
  }

  // ── 我的菜：她只说食材和大概用量，热量由程序算 ──────────
  function openRecipeEditor(id, presetName) {
    var found = id ? (state.recipes || []).filter(function (x) { return x.id === id; })[0] : null;
    ui.recipeDraft = found
      ? { id: found.id, name: found.name, items: found.items.map(function (it) { return { id: it.id, g: it.g }; }) }
      : { id: null, name: presetName || '', items: [] };
    renderRecipeEditor();
  }

  function renderRecipeEditor() {
    var d = ui.recipeDraft;
    if (!d) return;
    var calc = computeRecipe(d.items);
    var h = '<div class="sheet-h"><h3>' + (d.id ? '编辑菜谱' : '新建菜谱') +
      '</h3><button class="icon-btn" data-act="close-sheet">✕</button></div><div class="sheet-b">';

    h += '<div class="field"><label>这道菜叫什么</label><input class="input" id="recName" value="' +
      esc(d.name) + '" placeholder="例如：番茄炒蛋"></div>';

    h += '<div class="sec-title">放了什么（大概就行）</div>';
    if (!d.items.length) {
      h += '<div class="empty">还没有食材。点下面的按钮，搜食材、选份量即可。</div>';
    } else {
      d.items.forEach(function (it, i) {
        var f = getFood(it.id);
        var k = f ? Math.round(f.kcal * it.g / 100) : 0;
        h += '<div class="row"><span class="n">' + esc(f ? f.name : '已删除') + '</span>' +
          '<span class="g">' + it.g + 'g</span>' +
          '<span class="k">' + k + '</span>' +
          '<button class="x" data-act="rec-del" data-i="' + i + '">×</button></div>';
      });
    }
    h += '<button class="btn btn-ghost" style="margin-top:10px" data-act="rec-add">+ 加食材</button>';

    h += '<div class="notice green" style="margin-top:14px">' +
      '整份约 <b>' + calc.sum.kcal + ' kcal</b><br>' +
      '蛋白 ' + calc.sum.p + 'g · 碳水 ' + calc.sum.c + 'g · 脂肪 ' + calc.sum.f + 'g<br>' +
      '总重 ' + calc.totalG + 'g（每 100g 约 ' + calc.per100.kcal + ' kcal）' +
      '</div>';
    h += '<p class="tiny" style="margin-top:8px">用量不用精确，按平时的做法估就行。程序会按《中国食物成分表》自动折算。</p>';

    h += '</div><div class="sheet-f">' +
      '<button class="btn btn-line" data-act="close-sheet" style="flex:0 0 88px">取消</button>' +
      '<button class="btn" data-act="rec-save">保存</button></div>';
    openSheet(h);
    setTimeout(function () {
      var n = $('#recName');
      if (n) n.addEventListener('input', function () { if (ui.recipeDraft) ui.recipeDraft.name = n.value; });
    }, 60);
  }
  function blankLog() {
    return {
      meals: { breakfast: [], lunch: [], dinner: [], snack: [] },
      water: 0, steps: 0, pain: 0, backPain: 0, swollen: false, labor: false, training: [], done: [], note: ''
    };
  }
  function readLog(d) {
    var l = state.logs[d];
    if (!l) return blankLog();
    l.meals = l.meals || {};
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (m) { l.meals[m] = l.meals[m] || []; });
    l.training = l.training || [];
    return l;
  }
  function writeLog(d) {
    if (!state.logs[d]) state.logs[d] = blankLog();
    var l = state.logs[d];
    l.meals = l.meals || {};
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (m) { l.meals[m] = l.meals[m] || []; });
    l.training = l.training || [];
    return l;
  }
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._tid);
    t._tid = setTimeout(function () { t.classList.remove('on'); }, 2200);
  }

  // ── DeepSeek 今日饮食分析 ───────────────────────────────
  function analyzeTodayDiet() {
    var apiKey = readDietAiKey();
    var today = E.today();
    var log = readLog(today);
    var totals = E.dayTotals(log, getFood);
    var seq = (ui.dietAiSeq || 0) + 1;
    ui.dietAiSeq = seq;

    if (!apiKey) {
      ui.dietAi = {
        loading: false, result: '',
        error: '还没有保存 DeepSeek API Key。请先到「我的 → DeepSeek 饮食分析」填写并保存。'
      };
      render();
      return;
    }
    if (!totals.count) {
      ui.dietAi = { loading: false, result: '', error: '今天还没有餐食记录。请至少记录一项后再分析。' };
      render();
      return;
    }
    if (!window.DietAI) {
      ui.dietAi = {
        loading: false, result: '', error: '分析脚本没有加载成功，请刷新页面后重试。'
      };
      render();
      return;
    }

    var context = window.DietAI.buildContext(today, log, state.goals, getFood);
    var request = window.DietAI.createRequest(context, apiKey);
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    if (controller) request.options.signal = controller.signal;

    ui.dietAi = { loading: true, result: '', error: '' };
    render();
    timer = setTimeout(function () { if (controller) controller.abort(); }, window.DietAI.TIMEOUT_MS);

    fetch(request.url, request.options).then(function (response) {
      return response.text().then(function (raw) {
        if (!response.ok) throw new Error(window.DietAI.errorFor(response.status, raw));
        return window.DietAI.parseResponseText(raw);
      });
    }).then(function (text) {
      clearTimeout(timer);
      if (seq !== ui.dietAiSeq) return;
      ui.dietAi = { loading: false, result: text, error: '' };
      render();
    }).catch(function (error) {
      clearTimeout(timer);
      if (seq !== ui.dietAiSeq) return;
      ui.dietAi = {
        loading: false, result: '',
        error: window.DietAI.networkError(error)
      };
      render();
    });
  }

  // ── 存取 ────────────────────────────────────────────────
  function boot() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (!raw) {
      var s = E.defaultState();
      s.onboarded = false;
      return s;
    }
    try {
      var s2 = JSON.parse(raw);
      s2 = E.migrate(s2);
      s2.profile = s2.profile || {};
      s2.logs = s2.logs || {};
      s2.weighIns = s2.weighIns || [];
      s2.customFoods = s2.customFoods || [];
      s2.favorites = s2.favorites || [];
      s2.history = s2.history || [];
      s2.recipes = s2.recipes || [];
      s2.ai = s2.ai || { endpoint: '', key: '', model: '' };
      s2.medical = s2.medical || { kneeGrade: '', lumbarLevel: '', forbidden: [], recommended: [], note: '', nextVisit: '' };
      s2.medical.forbidden = s2.medical.forbidden || [];
      s2.medical.recommended = s2.medical.recommended || [];
      s2.rules = Object.assign({}, E.DEFAULT_RULES, s2.rules || {});
      s2.walk = s2.walk || { triggerSteps: 6000, capSteps: 4000 };
      s2.trainingMode = s2.trainingMode || '常规';
      s2.rotation = s2.rotation || { idx: 0, sessions: [] };
      if (!Array.isArray(s2.rotation.sessions)) s2.rotation.sessions = [];
      s2.goals = s2.goals || E.computeGoals(s2.profile, s2.rules);
      return s2;
    } catch (e) {
      var s3 = E.defaultState();
      s3.onboarded = false;
      return s3;
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast('保存失败：存储空间不足'); }
  }

  // ── 渲染入口 ────────────────────────────────────────────
  function render() {
    var v = $('#view');
    var html = '';
    try {
      if (ui.tab === 'home') html = viewHome();
      else if (ui.tab === 'today') html = viewToday();
      else if (ui.tab === 'train') html = viewTrain();
      else if (ui.tab === 'trend') html = viewTrend();
      else if (ui.tab === 'adapt') html = viewAdapt();
      else html = viewSettings();
    } catch (e) {
      html = '<div class="card"><div class="card-h"><h3>渲染出错</h3></div>' +
        '<p class="tiny">' + esc(e && e.message) + '</p>' +
        '<pre class="tiny" style="white-space:pre-wrap">' + esc(((e && e.stack) || '').split('\n').slice(0, 4).join('\n')) + '</pre></div>';
      if (window.__showErr) window.__showErr(esc(e && e.message));
    }
    v.innerHTML = html;
    $$('#tabbar .tab').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === ui.tab);
    });
    window.scrollTo(0, 0);
  }

  // ── 首页（统计看板）────────────────────────────────────
  function loggedDay(d) {
    var l = state.logs[d];
    if (!l || !l.meals) return false;
    return ['breakfast', 'lunch', 'dinner', 'snack'].some(function (m) { return (l.meals[m] || []).length > 0; });
  }

  function streakDays() {
    var d = E.today();
    if (!loggedDay(d)) d = E.addDays(d, -1);
    var n = 0;
    while (loggedDay(d) && n < 999) { n++; d = E.addDays(d, -1); }
    return n;
  }

  function viewHome() {
    var today = E.today();
    var log = readLog(today);
    var totals = E.dayTotals(log, getFood);
    var sc = E.scoreDay(totals, state.goals, log);
    var g = E.grade(sc.score);
    var color = g.cls === 'good' ? '#2f7d5d' : g.cls === 'warn' ? '#c1861a' : '#bf4438';

    var streak = streakDays();
    var totalDays = Object.keys(state.logs).filter(loggedDay).length;
    var sessions = (state.rotation && state.rotation.sessions) || [];
    var P = window.PLAN || {};
    var list = sessionsOf(state.trainingMode || '常规');
    var rot = rotationState();
    var nextTrain = list.length ? list[rot.idx % list.length] : null;

    // 28 天
    var cells = [];
    for (var i = 27; i >= 0; i--) {
      var dd = E.addDays(today, -i);
      var l = state.logs[dd];
      var t = l ? E.dayTotals(l, getFood) : { kcal: 0 };
      var s = t.kcal > 0 ? E.scoreDay(t, state.goals, l).score : -1;
      cells.push({ d: dd, s: s, swollen: !!(l && l.swollen), pain: l ? (l.pain || 0) : 0 });
    }
    var last7 = cells.slice(-7);
    var weekSwell = last7.filter(function (c) { return c.swollen; }).length;
    var weekScored = last7.filter(function (c) { return c.s >= 0; });
    var weekAvg = weekScored.length
      ? Math.round(weekScored.reduce(function (a, c) { return a + c.s; }, 0) / weekScored.length) : 0;
    var weekColor = weekAvg >= 85 ? '#2f7d5d' : weekAvg >= 70 ? '#3f9a72' : weekAvg >= 55 ? '#c1861a' : '#bf4438';

    // 剩余热量
    var left = Math.round(state.goals.kcal - totals.kcal);
    var pctKcal = state.goals.kcal > 0 ? Math.min(100, Math.round((totals.kcal / state.goals.kcal) * 100)) : 0;

    var h = '';

    // 搜索条
    h += '<button class="searchbar" data-act="open-search">' +
      '<span class="sb-ico">⌕</span><span>搜索食物和热量</span>' +
      '<span class="sb-tag">' + totals.count + ' 项已记</span></button>';

    // 还可吃
    h += '<div class="card remain">' +
      '<div class="card-h"><h3>今天还能吃</h3><span class="sub">目标 ' + fmt(state.goals.kcal) + ' kcal</span></div>' +
      '<div class="remain-num"><b>' + (left >= 0 ? fmt(left) : '−' + fmt(-left)) + '</b><span>千卡</span></div>' +
      '<div class="bar"><i class="' + (left < 0 ? 'over' : '') + '" style="width:' + pctKcal + '%"></i></div>' +
      '<div class="remain-foot"><span>已摄入 ' + fmt(totals.kcal) + '</span>' +
      '<span>蛋白 ' + fmt(totals.p) + '/' + state.goals.protein + 'g</span>' +
      '<span>蔬菜 ' + fmt(totals.veg) + 'g</span></div>' +
      '<button class="btn" style="margin-top:14px" data-act="tab" data-tab="today">去记录今天</button></div>';

    // 周状态分
    h += '<div class="card week-card">' +
      '<div class="ring ring-sm" style="--p:' + (weekAvg / 100).toFixed(3) + ';--c:' + weekColor + '">' +
      '<div class="ring-in ring-in-sm"><b>' + weekAvg + '</b><span>周状态分</span></div></div>' +
      '<div class="week-info"><b>近 7 天</b>' +
      '<span>记录 ' + weekScored.length + ' 天 · 训练 ' + sessions.filter(function (s) {
        return E.daysBetween(s.date, today) < 7;
      }).length + ' 次</span>' +
      '<span>肿胀 ' + weekSwell + ' 天' + (weekSwell ? ' · 注意减量' : ' · 状态稳定') + '</span></div>' +
      '<button class="icon-btn" data-act="tab" data-tab="trend" aria-label="看趋势">›</button></div>';

    // 2×2 宫格
    h += '<div class="tile-grid">';
    h += '<button class="tile" data-act="tab" data-tab="today"><div class="t-h">饮食<span>›</span></div>' +
      '<b>' + fmt(totals.kcal) + '</b><span>已摄入 / ' + fmt(state.goals.kcal) + ' kcal</span></button>';
    h += '<button class="tile" data-act="tab" data-tab="today"><div class="t-h">步数<span>›</span></div>' +
      '<b>' + fmt(log.steps || 0) + '</b><span>上限 ' + fmt(state.walk.capSteps) + ' 步</span></button>';
    h += '<button class="tile" data-act="tab" data-tab="trend"><div class="t-h">体重<span>›</span></div>' +
      '<b>' + (state.profile.weightKg || '—') + '</b><span>目标 ' + (state.profile.targetWeightKg || '—') + ' kg</span></button>';
    h += '<button class="tile" data-act="tab" data-tab="train"><div class="t-h">训练<span>›</span></div>' +
      '<b>' + (nextTrain ? esc(nextTrain.title.split('·')[0].replace('普拉提 ', '')) : '—') + '</b>' +
      '<span>' + (nextTrain ? '约 ' + nextTrain.min + ' 分钟' : '暂无安排') + '</span></button>';
    h += '</div>';

    // 精选食谱（食材、做法和约数区间都能直接查看）
    h += '<div class="card recipe-entry"><div class="card-h"><h3>精选食谱</h3><span class="sub">' +
      RECIPES.length + ' 道 · 家常好做</span></div>' +
      '<div class="recipe-entry-list">' +
      RECIPES.slice(0, 4).map(function (r) {
        return '<button data-act="view-builtin-recipe" data-id="' + r.id + '"><b>' + esc(r.name) + '</b>' +
          '<span>' + esc(r.cat) + ' · ' + r.kcalRange[0] + '–' + r.kcalRange[1] + ' kcal</span></button>';
      }).join('') +
      '</div><button class="btn btn-ghost recipe-all" data-act="open-recipe-library">浏览全部' +
      RECIPES.length + '道食谱 ›</button></div>';

    // 膝盖状态（我们的差异点）
    var todayPain = log.pain || 0, todayBack = log.backPain || 0;
    h += '<div class="card"><div class="card-h"><h3>膝盖与腰</h3><span class="sub">今天</span></div>' +
      '<div class="kv">' +
      '<div class="k"><b>' + todayPain + '/10</b><span>膝痛</span></div>' +
      '<div class="k"><b>' + todayBack + '/10</b><span>腰痛</span></div>' +
      '<div class="k"><b>' + (log.swollen ? '有' : '无') + '</b><span>膝盖肿胀</span></div>' +
      '<div class="k"><b>' + weekSwell + ' 天</b><span>近 7 天肿胀</span></div>' +
      '</div></div>';

    // 28 天热力图
    h += '<div class="card"><div class="card-h"><h3>最近 28 天</h3><span class="sub">颜色越深，当天做得越好</span></div>' +
      '<div class="heat">';
    cells.forEach(function (c) {
      var cls = c.s < 0 ? 'e' : c.s >= 85 ? 'h4' : c.s >= 70 ? 'h3' : c.s >= 55 ? 'h2' : 'h1';
      h += '<i class="' + cls + '" title="' + c.d + ' ' + (c.s < 0 ? '未记录' : c.s + ' 分') + '"></i>';
    });
    h += '</div><div class="legend"><span>少</span><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i><span>好</span></div>' +
      '<p class="tiny" style="margin-top:10px">连续记录 ' + streak + ' 天 · 累计 ' + totalDays + ' 天 · 完成训练 ' + sessions.length + ' 次</p></div>';

    // 提醒
    var alerts = [];
    if (weekSwell > 0) alerts.push({ cls: 'red', text: '近 7 天有 ' + weekSwell + ' 天膝盖肿胀，今天走路减半，训练只做躺/坐动作。' });
    var mv = (state.medical || {}).nextVisit;
    if (mv) {
      var dd2 = E.daysBetween(today, mv);
      if (dd2 >= 0 && dd2 <= 7) alerts.push({ cls: 'green', text: '距离复诊还有 ' + dd2 + ' 天。' });
    }
    if ((state.medical || {}).forbidden && state.medical.forbidden.length) {
      alerts.push({ cls: '', text: '医嘱生效中：' + state.medical.forbidden.length + ' 项禁忌，训练已自动避开。' });
    }
    if (!loggedDay(today)) alerts.push({ cls: '', text: '今天还没记录，记一顿只要 10 秒。' });
    if (alerts.length) {
      h += '<div class="card"><div class="card-h"><h3>提醒</h3></div>';
      alerts.slice(0, 3).forEach(function (a) {
        h += '<div class="notice ' + a.cls + '" style="margin-bottom:8px">' + esc(a.text) + '</div>';
      });
      h += '</div>';
    }

    return h;
  }

  // ── 今日 ────────────────────────────────────────────────
  function viewToday() {
    var log = readLog(ui.date);
    var totals = E.dayTotals(log, getFood);
    var sc = E.scoreDay(totals, state.goals, log);
    var g = E.grade(sc.score);
    var color = g.cls === 'good' ? '#2f7d5d' : g.cls === 'warn' ? '#c1861a' : '#bf4438';
    var isToday = ui.date === E.today();

    var h = '';
    h += '<div class="datebar">' +
      '<div class="d">' + cnDate(ui.date) + (isToday ? ' <span class="tag g">今天</span>' : '') + '</div>' +
      '<div class="nav">' +
      '<button data-act="prev-day" aria-label="前一天">‹</button>' +
      '<button data-act="next-day" aria-label="后一天"' + (isToday ? ' disabled' : '') + '>›</button>' +
      '</div></div>';

    // 评分
    h += '<div class="card"><div class="hero">' +
      '<div class="ring" style="--p:' + (sc.score / 100).toFixed(3) + ';--c:' + color + '">' +
      '<div class="ring-in"><b>' + sc.score + '</b><span>今日得分</span></div></div>' +
      '<div class="hero-side"><span class="grade ' + g.cls + '">' + g.text + '</span>' +
      '<div class="mini-stats">' +
      '<div class="mini"><b>' + fmt(totals.kcal) + '</b><span>热量 / ' + state.goals.kcal + ' kcal</span></div>' +
      '<div class="mini"><b>' + fmt(totals.p) + '</b><span>蛋白 / ' + state.goals.protein + ' g</span></div>' +
      '<div class="mini"><b>' + fmt(totals.veg) + '</b><span>蔬菜 / ' + state.goals.veg + ' g</span></div>' +
      '<div class="mini"><b>' + fmt(log.water || 0) + '</b><span>饮水 / ' + state.goals.water + ' ml</span></div>' +
      '</div></div></div></div>';

    if (isToday) {
      var da = ui.dietAi || { loading: false, result: '', error: '' };
      var dietKeySaved = !!readDietAiKey();
      h += '<div class="card"><div class="card-h"><h3>AI 分析今日饮食</h3><span class="sub">DeepSeek · deepseek-flash</span></div>' +
        '<p class="tiny" style="margin-bottom:10px">把今天的餐食、热量和蛋白质发送给 DeepSeek，返回是否达标、主要缺口和下一餐具体建议。</p>' +
        '<p class="tiny" style="margin-bottom:10px">API Key：' +
        (dietKeySaved ? '已保存在这个浏览器，不会写入备份或上传到其他服务' : '尚未保存，请先到「我的」填写') + '。</p>';
      if (da.loading) {
        h += '<div class="notice" aria-live="polite">正在分析今天的记录，请稍候…</div>';
      } else if (da.error) {
        h += '<div class="notice red" role="alert">' + esc(da.error) + '</div>';
      } else if (da.result) {
        h += '<div class="ai-result" aria-live="polite">' + esc(da.result) + '</div>';
      }
      h += '<button class="btn" style="margin-top:12px" data-act="analyze-diet"' +
        (da.loading ? ' disabled' : '') + '>' + (da.loading ? '正在分析…' : 'AI 分析今日饮食') + '</button></div>';
    }

    // 红绿灯
    h += '<div class="card"><div class="card-h"><h3>营养红绿灯</h3><span class="sub">绿=达标 黄=接近 红=不足</span></div><div class="lamps">';
    sc.parts.forEach(function (p) {
      var pct = Math.min(100, Math.round(p.ratio * 100));
      var cls = p.status === 'neutral' ? 'neutral' : p.status;
      var fillCls = p.status === 'warn' ? 'warn' : p.status === 'bad' ? 'bad' : '';
      h += '<div class="lamp"><span class="dot ' + cls + '"></span>' +
        '<span class="lb">' + p.label + '</span>' +
        '<span class="track"><span class="fill ' + fillCls + '" style="width:' + pct + '%"></span></span>' +
        '<span class="val">' + fmt(p.value) + ' / ' + p.goal + ' ' + p.unit + '</span></div>';
    });
    h += '</div></div>';

    // 餐次
    h += '<div class="card"><div class="card-h"><h3>今天吃了什么</h3><span class="sub">' + totals.count + ' 项</span></div>';
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (m) {
      var list = log.meals[m] || [];
      var mkcal = list.reduce(function (a, e) {
        var f = getFood(e.id); return a + (f ? f.kcal * e.g / 100 : 0);
      }, 0);
      h += '<div class="meal"><div class="meal-h">' +
        '<span class="nm">' + MEALS[m] + '<span>' + (list.length ? fmt(mkcal) + ' kcal' : '') + '</span></span>' +
        '<button class="add-btn" data-act="open-food" data-meal="' + m + '">+ 添加</button></div>';
      if (!list.length) {
        h += '<div class="empty">还没有记录</div>';
      } else {
        list.forEach(function (e, i) {
          var f = getFood(e.id);
          h += '<div class="row"><span class="n">' + esc(f ? f.name : '已删除食物') + '</span>' +
            '<span class="g">' + e.g + 'g</span>' +
            '<span class="k">' + (f ? fmt(f.kcal * e.g / 100) : '?') + '</span>' +
            '<button class="x" data-act="del-entry" data-meal="' + m + '" data-i="' + i + '" aria-label="删除">×</button></div>';
        });
      }
      h += '</div>';
    });
    h += '</div>';

    // 我的菜
    var rs = state.recipes || [];
    h += '<div class="card"><div class="card-h"><h3>我的菜谱</h3>' +
      '<button class="act" data-act="new-recipe">+ 新建</button></div>';
    if (!rs.length) {
      h += '<p class="tiny">把她常做的菜录一次：只需要说食材和大概用量（番茄 2 个、鸡蛋 2 个、油 1 勺），热量自动算好，她不用自己算。</p>';
    } else {
      rs.slice(0, 4).forEach(function (r) {
        var whole = Math.round((r.per100.kcal || 0) * (r.totalG || 0) / 100);
        h += '<div class="row"><span class="n">' + esc(r.name) + '</span>' +
          '<span class="g">' + (r.totalG || 0) + 'g</span>' +
          '<span class="k">' + whole + '</span>' +
          '<button class="x" data-act="pick-recipe" data-id="' + r.id + '" title="记一份">+</button></div>';
      });
    }
    h += '</div>';

    // 身体与训练
    var pains = log.pain || 0;
    h += '<div class="card"><div class="card-h"><h3>身体与训练</h3><span class="sub">决定明天怎么调</span></div>';

    h += '<div class="field"><label>饮水</label><div class="stepper">' +
      '<button data-act="water" data-d="-250">−</button>' +
      '<span class="v">' + fmt(log.water || 0) + ' ml</span>' +
      '<button data-act="water" data-d="250">+</button></div></div>';

    h += '<div class="field"><label>步数</label><input class="input" type="number" inputmode="numeric" min="0" step="100" value="' + (log.steps || '') + '" placeholder="今天走了多少步" data-act="set-steps"></div>';

    h += '<div class="field"><label>膝盖疼痛（0 无痛 – 10 最痛）：<b id="painVal">' + pains + '</b></label>' +
      '<input type="range" min="0" max="10" step="1" value="' + pains + '" id="painRange" style="width:100%"></div>';

    var bp = log.backPain || 0;
    h += '<div class="field"><label>腰部疼痛（0 无痛 – 10 最痛）：<b id="backVal">' + bp + '</b></label>' +
      '<input type="range" min="0" max="10" step="1" value="' + bp + '" id="backRange" style="width:100%"></div>';

    h += '<div class="field"><label>今天干体力活了</label><div class="seg">' +
      '<button class="' + (log.labor ? '' : 'on') + '" data-act="labor" data-v="0">没有</button>' +
      '<button class="' + (log.labor ? 'on' : '') + '" data-act="labor" data-v="1">有</button></div>' +
      '<p class="tiny" style="margin-top:6px">干体力活那天本身就等于一次大负荷训练，不要再加练下肢。</p></div>';

    h += '<div class="field"><label>有没有肿胀</label><div class="seg">' +
      '<button class="' + (log.swollen ? '' : 'on') + '" data-act="swollen" data-v="0">没有</button>' +
      '<button class="' + (log.swollen ? 'on' : '') + '" data-act="swollen" data-v="1">肿胀</button></div>' +
      '<p class="tiny" style="margin-top:6px">肿了就退一档：走路减半、训练只做躺/坐动作。</p></div>';

    var TR = ['普拉提', '有氧', '散步'];
    h += '<div class="field"><label>完成训练</label><div class="chips">';
    TR.forEach(function (t) {
      var on = (log.training || []).indexOf(t) >= 0;
      h += '<button class="chip ' + (on ? 'on' : '') + '" data-act="training" data-v="' + t + '">' + t + '</button>';
    });
    h += '</div></div>';

    h += '<div class="field"><label>备注</label><input class="input" value="' + esc(log.note || '') + '" placeholder="例如：今天走了 7000 步，膝盖有点胀" data-act="set-note"></div>';
    h += '</div>';

    // 智能提示
    var tips = quickTips(totals, sc, log);
    if (tips.length) {
      h += '<div class="card"><div class="card-h"><h3>今天还差什么</h3></div>';
      tips.forEach(function (t) {
        h += '<div class="notice ' + (t.cls || '') + '" style="margin-bottom:8px">' + t.text + '</div>';
      });
      h += '</div>';
    }

    // 家常菜微调：不换菜，只改做法和分量
    var tw = homeTweaks(totals, state.goals, log);
    h += '<div class="card"><div class="card-h"><h3>家常菜怎么改</h3><span class="sub">不换菜，只改这三处</span></div>';
    tw.forEach(function (x, i) {
      h += '<div class="list-item"' + (i === 0 ? ' style="border-top:0"' : '') + '>' +
        '<div class="t">' + (i + 1) + '</div><div class="c"><b>' + esc(x.t) + '</b><p>' + esc(x.d) + '</p></div></div>';
    });
    h += '</div>';

    return h;
  }

  // 基于当天数据，给出「改分量/改做法」而不是「换菜单」的建议
  function homeTweaks(t, g, log) {
    var out = [];
    if (t.kcal > g.kcal * 1.05) {
      out.push({ t: '主食减三分之一', d: '米饭从一碗减到 2/3 碗，或者换成等量红薯/玉米。菜不用换。' });
    }
    if (t.oil > g.oil) {
      out.push({ t: '油减半', d: '今天油已 ' + Math.round(t.oil) + 'g（目标 ' + g.oil + 'g）。下一餐炒改蒸、白灼或凉拌；红烧的菜先用热水过一遍。' });
    }
    if (t.p < g.protein * 0.8) {
      out.push({ t: '每餐加一掌蛋白', d: '不用改菜，只在现有基础上加：早餐一个蛋，午晚各加一块豆腐或一份鱼/鸡胸。' });
    }
    if (t.veg < g.veg * 0.6) {
      out.push({ t: '菜量翻倍', d: '同样的菜，做的时候多抓一把绿叶菜下锅，不额外添油。' });
    }
    if (out.length < 3) {
      out.push({ t: '吃的顺序', d: '先吃菜和肉，最后吃主食。同一桌菜，饱腹感差一大截。' });
    }
    if (out.length < 3) {
      out.push({ t: '汤只吃料', d: '老火汤里主要是油和嘌呤，蛋白质还在肉里，捞料吃、不喝汤底。' });
    }
    return out.slice(0, 3);
  }

  function quickTips(totals, sc, log) {
    var out = [];
    var g = state.goals;
    if (totals.count === 0) {
      out.push({ text: '还没记录。点上面任意餐次的「+ 添加」，10 秒记一顿。', cls: 'green' });
      return out;
    }
    var pLeft = g.protein - totals.p;
    if (pLeft > 15) out.push({ text: '蛋白还差 ' + fmt(pLeft) + 'g，可以加 1 个鸡蛋 + 200ml 牛奶，或一份鸡胸/豆腐。' });
    var vLeft = g.veg - totals.veg;
    if (vLeft > 150) out.push({ text: '蔬菜还差 ' + fmt(vLeft) + 'g，晚上一大盘绿叶菜就够。', cls: totals.veg < 150 ? 'red' : '' });
    if (totals.oil > g.oil * 1.3) out.push({ text: '烹调油已超 ' + fmt(totals.oil) + 'g，下一餐改蒸、煮、凉拌。', cls: 'red' });
    if (totals.kcal > g.kcal * 1.1) out.push({ text: '热量超了 ' + fmt(totals.kcal - g.kcal) + ' kcal，晚上少主食、多蔬菜。', cls: 'red' });
    if (log.swollen) out.push({ text: '今天有肿胀：明天步数减半，训练只做躺/坐动作，冰敷 10 分钟。', cls: 'red' });
    if ((log.pain || 0) >= 6) out.push({ text: '膝盖疼痛 ' + log.pain + ' 分偏高，明天暂停走路，只做等长收缩。', cls: 'red' });
    if ((log.backPain || 0) >= 6) out.push({ text: '腰痛 ' + log.backPain + ' 分：今天别练负重和弯腰，只做核心等长（麦吉尔三大项）+ 散步。', cls: 'red' });
    if (log.labor) out.push({ text: '今天干了体力活，本身就算一次大负荷，训练免了，把蛋白吃够就行。', cls: '' });
    var mv = (state.medical || {}).nextVisit;
    if (mv) {
      var dd = E.daysBetween(E.today(), mv);
      if (dd >= 0 && dd <= 7) out.push({ text: '距离复诊还有 ' + dd + ' 天，记得把最近的疼痛和肿胀记录带上。', cls: 'green' });
    }
    if (log.steps > state.walk.capSteps * 1.2) out.push({ text: '步数 ' + fmt(log.steps) + ' 超过上限 ' + fmt(state.walk.capSteps) + '，这是发炎的主要来源。', cls: 'red' });
    if (!out.length) out.push({ text: '各项都在目标附近，保持就好。', cls: 'green' });
    return out.slice(0, 4);
  }

  // ── 训练小结 ────────────────────────────────────────────
  function openSessionSummary(sm, next) {
    var h = '<div class="sheet-h"><h3>这次练完了</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>' +
      '<div class="sheet-b">' +
      '<div class="remain-num"><b>' + sm.done + '</b><span>/ ' + sm.total + ' 个动作</span></div>' +
      '<p class="tiny" style="margin-top:6px">' + esc(sm.title) + ' · 约 ' + sm.minutes + ' 分钟' +
      (sm.groups ? ' · ' + esc(sm.groups) : '') + '</p>';

    if (sm.total > 0 && sm.done < sm.total) {
      h += '<div class="notice" style="margin-top:12px">有 ' + (sm.total - sm.done) +
        ' 个动作没勾。如果是不舒服或做不来，告诉我是哪个，我换掉；如果只是忘了点，不用补。</div>';
    }
    if (sm.swollen || sm.pain >= 5 || sm.backPain >= 5) {
      h += '<div class="notice red" style="margin-top:10px">今天有肿胀或疼痛偏高。下次把这套的组数减半，负重动作（靠墙静蹲）先停，只做躺/坐动作。</div>';
    } else if (sm.done > 0) {
      h += '<div class="notice green" style="margin-top:10px">今天没有异常反应。明天如果膝盖不肿、疼痛没有比今天高，这套就可以按原量继续。</div>';
    }

    h += '<div class="sec-title">下一次</div>' +
      '<p class="tiny">' + (next ? esc(next.title) + ' · 约 ' + next.min + ' 分钟' : '暂无安排') + '，想练的时候去训练页点开就行。</p>';
    h += '</div><div class="sheet-f"><button class="btn" data-act="close-sheet">知道了</button></div>';
    openSheet(h);
  }

  // ── 训练（轮换制，不按星期排）──────────────────────────
  function rotationState() {
    if (!state.rotation) state.rotation = { idx: 0, sessions: [] };
    if (!Array.isArray(state.rotation.sessions)) state.rotation.sessions = [];
    if (typeof state.rotation.idx !== 'number') state.rotation.idx = 0;
    return state.rotation;
  }

  function sessionsOf(mode) {
    var P = window.PLAN || {};
    var S = P.SESSIONS || {};
    return S[mode] || S['常规'] || [];
  }

  function viewTrain() {
    var P = window.PLAN || { EX: {}, SESSIONS: {}, FOLLOW: [] };
    var mode = state.trainingMode || '常规';
    var list = sessionsOf(mode);
    var rot = rotationState();
    var next = list.length ? list[rot.idx % list.length] : null;
    var picked = null;
    if (ui.sessionKey) {
      list.forEach(function (s) { if (s.key === ui.sessionKey) picked = s; });
    }
    var cur = picked || next;

    var today = E.today();
    var log = readLog(today);
    var done = log.done || [];

    // 医嘱优先：命中禁忌的动作直接剔除
    var med = state.medical || {};
    var forb = med.forbidden || [];
    var hidden = [];
    var exList = ((cur && cur.ex) || []).filter(function (id) {
      var e = P.EX[id];
      if (!e) return false;
      var bad = (e.contra || []).filter(function (c) { return forb.indexOf(c) >= 0; });
      if (bad.length) { hidden.push(e.name); return false; }
      return true;
    });

    var recent = rot.sessions.filter(function (s) {
      var d = E.daysBetween(s.date, today);
      return d >= 0 && d < 14;
    });
    var lastDate = rot.sessions.length ? rot.sessions[rot.sessions.length - 1].date : '';

    var h = '';

    h += '<div class="card"><div class="card-h"><h3>练了才算</h3><span class="sub">不按星期排</span></div>' +
      '<div class="kv">' +
      '<div class="k"><b>' + recent.length + ' 次</b><span>最近 14 天</span></div>' +
      '<div class="k"><b>' + (lastDate ? lastDate.slice(5) : '—') + '</b><span>上次训练</span></div>' +
      '</div>' +
      '<p class="tiny" style="margin-top:10px">一周 2–3 次就够。空几天不影响，接着上次的往下走就行——没有连续打卡，也不会断签。</p></div>';

    // 训练反馈
    if (window.Training) {
      var an = window.Training.analyze(state, window.PLAN || {}, today);
      var maxG = 1;
      ['臀腿', '核心腰腹', '上肢', '有氧'].forEach(function (k) { maxG = Math.max(maxG, an.groups[k] || 0); });
      h += '<div class="card"><div class="card-h"><h3>训练反馈</h3><span class="sub">近 28 天 ' + an.s28 + ' 次</span></div>';
      an.items.forEach(function (it) {
        var cls = it.level === 'good' ? 'notice green' : it.level === 'warn' ? 'notice red' : 'notice';
        h += '<div class="' + cls + '" style="margin-bottom:8px"><b>' + esc(it.title) + '</b><br>' + esc(it.text) + '</div>';
      });
      if (an.totalDone > 0) {
        h += '<div class="sec-title">练到的部位（近 28 天 ' + an.totalDone + ' 个动作）</div>';
        ['臀腿', '核心腰腹', '上肢', '有氧'].forEach(function (k) {
          var v = an.groups[k] || 0;
          var pct = Math.round((v / maxG) * 100);
          h += '<div class="lamp" style="margin-bottom:8px"><span class="lb">' + k + '</span>' +
            '<span class="track"><span class="fill" style="width:' + pct + '%"></span></span>' +
            '<span class="val">' + v + ' 个</span></div>';
        });
      }
      h += '</div>';
    }

    if (forb.length || med.kneeGrade || med.lumbarLevel) {
      h += '<div class="card" style="border-left:3px solid #c1861a">' +
        '<div class="card-h"><h3>医生的话优先</h3><span class="sub">已生效</span></div>';
      if (med.kneeGrade || med.lumbarLevel) {
        h += '<p class="tiny" style="margin-bottom:8px">诊断：' +
          [med.kneeGrade, med.lumbarLevel].filter(Boolean).map(esc).join(' · ') + '</p>';
      }
      if (forb.length) {
        h += '<p class="tiny" style="margin-bottom:8px">禁止：' +
          forb.map(function (k) { return FORBID[k] || k; }).join('、') + '</p>';
      }
      if ((med.recommended || []).length) {
        h += '<p class="tiny" style="margin-bottom:8px">建议：' +
          med.recommended.map(function (k) { return RECOMMEND[k] || k; }).join('、') + '</p>';
      }
      if (med.note) h += '<div class="notice" style="margin-top:8px">' + esc(med.note) + '</div>';
      h += '</div>';
    }

    h += '<div class="card"><div class="card-h"><h3>训练模式</h3><span class="sub">由「调整」页自动切换</span></div>' +
      '<span class="mode-badge ' + (mode === '仅核心' ? 'alert' : '') + '">' + mode + '</span>' +
      '<p class="tiny" style="margin-top:10px">' +
      (mode === '仅核心'
        ? '最近腰痛偏多，已切到「仅核心」：只做鸟狗、死虫、侧桥 + 散步，暂停下肢负重和弯腰类动作。腰痛连续一周 ≤3 分且膝盖不肿，会自动切回常规。'
        : '膝盖肿胀 ≥3 天，或腰痛 ≥3 天且平均 ≥5 分时，会自动切到「仅核心」。') +
      '</p></div>';

    if (cur) {
      h += '<div class="card"><div class="card-h"><h3>' + (picked ? '这次练：' : '下次练：') + esc(cur.title) +
        '</h3><span class="sub">约 ' + cur.min + ' 分钟</span></div>';
      if (cur.follow) {
        h += '<a class="btn btn-ghost" style="margin-bottom:12px;text-decoration:none" href="https://www.bilibili.com/video/' +
          cur.follow + '/" target="_blank" rel="noopener">▶ 跟着整套视频练（B 站）</a>';
      }
      exList.forEach(function (id) {
        var e = P.EX[id]; if (!e) return;
        var on = done.indexOf(id) >= 0;
        h += '<div class="ex">' +
          '<button class="ck ' + (on ? 'on' : '') + '" data-act="ex" data-id="' + id + '" aria-label="标记完成">✓</button>' +
          '<div class="ex-main"><b>' + esc(e.name) + '</b>' +
          '<div class="dose">' + esc(e.dose) + '</div>' +
          '<div class="cue">' + e.cues.map(esc).join(' · ') + '</div></div>' +
          '<div class="ex-act">' +
          (e.url ? '<a href="' + e.url + '" target="_blank" rel="noopener">看视频</a>' : '') +
          '<a class="alt" href="' + e.search + '" target="_blank" rel="noopener">' + (e.url ? '更多' : '找视频') + '</a>' +
          '</div></div>';
      });
      if (hidden.length) {
        h += '<div class="notice" style="margin-top:10px">按医嘱已暂停：' + hidden.join('、') + '。复诊确认后再恢复。</div>';
      }
      h += '<button class="btn" style="margin-top:14px" data-act="finish-session" data-key="' + cur.key + '">这次练完了，记一笔</button>';
      h += '</div>';
    }

    h += '<div class="card"><div class="card-h"><h3>想练别的？</h3><span class="sub">随便挑，不用按顺序</span></div>' +
      '<div class="chips" style="flex-wrap:wrap">';
    list.forEach(function (s) {
      h += '<button class="chip ' + (cur && s.key === cur.key ? 'on' : '') + '" data-act="pick-session" data-key="' +
        s.key + '">' + esc(s.title) + ' · ' + s.min + '分</button>';
    });
    if (picked) {
      h += '<button class="chip" data-act="pick-session" data-key="">回到下次</button>';
    }
    h += '</div></div>';

    h += '<div class="card"><div class="card-h"><h3>有氧 · 方便就做</h3><span class="sub">不计入轮换</span></div>';
    sessionsOf('有氧').forEach(function (s) {
      var e = P.EX[s.ex[0]];
      if (!e) return;
      h += '<div class="ex"><div class="ex-main"><b>' + esc(e.name) + '</b>' +
        '<div class="dose">' + esc(e.dose) + '</div>' +
        '<div class="cue">' + e.cues.map(esc).join(' · ') + '</div></div>' +
        '<div class="ex-act"><a class="alt" href="' + e.search + '" target="_blank" rel="noopener">找视频</a></div></div>';
    });
    h += '<p class="tiny" style="margin-top:10px">走路当天记得看步数上限（今日页会算）。</p></div>';

    if (rot.sessions.length) {
      h += '<div class="card"><div class="card-h"><h3>最近记录</h3><span class="sub">共 ' + rot.sessions.length + ' 次</span></div>';
      rot.sessions.slice(-8).reverse().forEach(function (s) {
        var title = s.key;
        list.forEach(function (x) { if (x.key === s.key) title = x.title; });
        h += '<div class="list-item"><div class="t">' + s.date.slice(5) + '</div>' +
          '<div class="c"><b>' + esc(title) + '</b></div></div>';
      });
      h += '</div>';
    }

    h += '<div class="card"><div class="card-h"><h3>三条铁律</h3></div>' +
      '<div class="notice green" style="margin-bottom:8px">疼痛 ≤3 分才能继续；第二天更痛或肿了，立刻退回上一档。</div>' +
      '<div class="notice" style="margin-bottom:8px">干体力活的那天，本身就算一次大负荷训练，不要再加练下肢。</div>' +
      '<div class="notice">腰突急性期（腿麻、放射痛）只做核心等长和散步，不做弯腰、负重、扭转。</div></div>';

    h += '<div class="card"><div class="card-h"><h3>跟练视频</h3><span class="sub">B 站，点开即看</span></div>';
    (P.FOLLOW || []).forEach(function (f) {
      h += '<a class="follow" href="' + f.url + '" target="_blank" rel="noopener">' +
        '<b><span class="tg">' + esc(f.tag) + '</span>' + esc(f.title) + '</b>' +
        '<span>bilibili.com · 新窗口播放</span></a>';
    });
    h += '<p class="tiny" style="margin-top:10px">视频是 B 站公开内容，可能被作者删除或改动。链接失效时点动作右边的「更多 / 找视频」跳搜索页，自己挑一个跟练。</p></div>';
    return h;
  }

  // ── 月历（饮食 + 训练合一）──────────────────────────────
  function monthCard() {
    var now = new Date();
    var y = (ui.calY == null) ? now.getFullYear() : ui.calY;
    var m = (ui.calM == null) ? now.getMonth() : ui.calM;
    var firstDow = new Date(y, m, 1).getDay();
    var days = new Date(y, m + 1, 0).getDate();
    var todayStr = E.today();
    var sessByDate = {};
    ((state.rotation && state.rotation.sessions) || []).forEach(function (s) { sessByDate[s.date] = s.key; });
    var monthDone = 0;
    Object.keys(sessByDate).forEach(function (d) {
      if (d.indexOf(y + '-' + (m < 9 ? '0' : '') + (m + 1)) === 0) monthDone++;
    });

    var h = '<div class="card"><div class="card-h"><h3>月历</h3><span class="sub">本月训练 ' + monthDone + ' 次</span></div>';
    h += '<div class="cal-h"><button data-act="cal-prev" aria-label="上个月">‹</button>' +
      '<b>' + y + ' 年 ' + (m + 1) + ' 月</b><button data-act="cal-next" aria-label="下个月">›</button></div>';
    h += '<div class="cal-grid">';
    ['日', '一', '二', '三', '四', '五', '六'].forEach(function (w) {
      h += '<div class="cal-wd">' + w + '</div>';
    });
    for (var i = 0; i < firstDow; i++) h += '<div class="cal-cell blank"></div>';
    for (var d = 1; d <= days; d++) {
      var ds = y + '-' + (m < 9 ? '0' : '') + (m + 1) + '-' + (d < 10 ? '0' : '') + d;
      var log = state.logs[ds];
      var t = log ? E.dayTotals(log, getFood) : { kcal: 0 };
      var sc = t.kcal > 0 ? E.scoreDay(t, state.goals, log).score : -1;
      var cls = sc < 0 ? '' : sc >= 85 ? 'd4' : sc >= 70 ? 'd3' : sc >= 55 ? 'd2' : 'd1';
      var hasTrain = !!sessByDate[ds];
      h += '<button class="cal-cell ' + cls + (ds === todayStr ? ' today' : '') +
        '" data-act="day-detail" data-d="' + ds + '">' + d +
        (hasTrain ? '<span class="tdot"></span>' : '') + '</button>';
    }
    h += '</div><div class="cal-legend">' +
      '<span><i style="background:#2f7d5d"></i>当天饮食达标</span>' +
      '<span><i style="background:#cfe3d8"></i>偏少/一般</span>' +
      '<span><i style="background:#c1861a;border-radius:50%"></i>有训练</span>' +
      '</div></div>';
    return h;
  }

  function openDayDetail(ds) {
    var log = readLog(ds);
    var t = E.dayTotals(log, getFood);
    var sc = t.kcal > 0 ? E.scoreDay(t, state.goals, log) : null;
    var sess = ((state.rotation && state.rotation.sessions) || []).filter(function (s) { return s.date === ds; });
    var list = sessionsOf(state.trainingMode || '常规');

    var h = '<div class="sheet-h"><h3>' + ds + '</h3><button class="icon-btn" data-act="close-sheet">✕</button></div><div class="sheet-b">';
    h += '<div class="kv">' +
      '<div class="k"><b>' + (t.kcal ? fmt(t.kcal) : '—') + '</b><span>热量 kcal</span></div>' +
      '<div class="k"><b>' + (t.p ? fmt(t.p) : '—') + '</b><span>蛋白 g</span></div>' +
      '<div class="k"><b>' + (sc ? sc.score : '—') + '</b><span>当日评分</span></div>' +
      '<div class="k"><b>' + (log.steps || 0) + '</b><span>步数</span></div>' +
      '</div>';
    if (sess.length) {
      sess.forEach(function (s) {
        var title = s.key;
        list.forEach(function (x) { if (x.key === s.key) title = x.title; });
        h += '<div class="notice green" style="margin-top:10px">训练：' + esc(title) + '</div>';
      });
    } else {
      h += '<div class="notice" style="margin-top:10px">这天没有训练记录。</div>';
    }
    if (log.pain || log.backPain || log.swollen) {
      h += '<p class="tiny" style="margin-top:10px">膝痛 ' + (log.pain || 0) + '/10 · 腰痛 ' +
        (log.backPain || 0) + '/10' + (log.swollen ? ' · 膝盖肿胀' : '') + '</p>';
    }
    h += '</div>';
    openSheet(h);
  }

  // ── 趋势 ────────────────────────────────────────────────
  function viewTrend() {
    var h = monthCard();
    h += '<div class="card"><div class="card-h"><h3>体重趋势</h3><span class="sub">最近 14 次</span></div>' + weightChart() + '</div>';
    h += '<div class="card"><div class="card-h"><h3>近 7 天热量</h3><span class="sub">目标 ' + state.goals.kcal + ' kcal</span></div>' + kcalBars() + '</div>';
    h += reportCard(true);
    h += '<div class="card"><div class="card-h"><h3>记录体重 / 腰围</h3></div>' +
      '<div class="grid2"><div class="field"><label>体重 kg</label><input class="input" id="wKg" type="number" step="0.1" inputmode="decimal" value="' + (state.profile.weightKg || '') + '"></div>' +
      '<div class="field"><label>腰围 cm（可选）</label><input class="input" id="wWaist" type="number" step="0.5" inputmode="decimal" placeholder="—"></div></div>' +
      '<button class="btn" data-act="save-weight">记录今天</button></div>';
    return h;
  }

  function weightChart() {
    var ws = (state.weighIns || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(-14);
    if (ws.length < 2) return '<div class="empty">再记录一次体重（在下方），就能看到趋势线。</div>';
    var W = 300, H = 112, pad = 8;
    var vals = ws.map(function (w) { return w.kg; });
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (max - min < 1) { min -= 0.5; max += 0.5; }
    var span = max - min;
    var pts = ws.map(function (w, i) {
      var x = pad + (W - pad * 2) * (ws.length === 1 ? 0.5 : i / (ws.length - 1));
      var y = pad + (H - pad * 2) * (1 - (w.kg - min) / span);
      return [x, y];
    });
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    var area = d + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (H - pad) + ' L' + pts[0][0].toFixed(1) + ' ' + (H - pad) + ' Z';
    var first = ws[0].kg, last = ws[ws.length - 1].kg;
    var diff = last - first;
    var color = diff <= 0 ? '#2f7d5d' : '#bf4438';

    var svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="wg" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + color + '" stop-opacity=".18"/>' +
      '<stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#wg)"/>' +
      '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
    pts.forEach(function (p) { svg += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.6" fill="#fff" stroke="' + color + '" stroke-width="1.8"/>'; });
    svg += '<text x="' + pad + '" y="' + (H - 1) + '" font-size="8" fill="#9caaa3">' + first.toFixed(1) + '</text>' +
      '<text x="' + (W - pad) + '" y="' + (H - 1) + '" font-size="8" fill="#9caaa3" text-anchor="end">' + last.toFixed(1) + '</text>' +
      '</svg>';

    var target = state.profile.targetWeightKg || 0;
    return svg +
      '<div class="kv" style="margin-top:12px">' +
      '<div class="k"><b>' + last.toFixed(1) + ' kg</b><span>当前体重</span></div>' +
      '<div class="k"><b style="color:' + color + '">' + (diff > 0 ? '+' : '') + diff.toFixed(1) + ' kg</b><span>区间变化</span></div>' +
      '<div class="k"><b>' + (target ? (last - target).toFixed(1) : '—') + ' kg</b><span>距目标</span></div>' +
      '<div class="k"><b>' + (state.profile.weightKg / Math.pow(state.profile.heightCm / 100, 2)).toFixed(1) + '</b><span>BMI</span></div>' +
      '</div>';
  }

  function rangeLine(r) {
    return '每份约 ' + r.kcalRange[0] + '–' + r.kcalRange[1] + ' kcal · 蛋白质约 ' +
      r.proteinRange[0] + '–' + r.proteinRange[1] + 'g';
  }

  function recipeCatalogHtml() {
    var q = ui.search.trim().toLowerCase();
    var list = RECIPES.filter(function (r) {
      if (ui.cat !== '全部' && r.cat !== ui.cat) return false;
      if (!q) return true;
      var names = r.items.map(function (it) {
        var f = getFood(it.id);
        return f ? f.name : '';
      }).join(' ');
      return (r.name + ' ' + r.cat + ' ' + names + ' ' + r.method).toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) return '<div class="empty">没找到，试试菜名或食材，例如“虾仁”“豆腐”。</div>';
    return list.map(function (r) {
      var ingredients = r.items.map(function (it) {
        var f = getFood(it.id);
        return f ? f.name : '食材';
      }).join('、');
      return '<div class="recipe-card"><button class="recipe-main" data-act="view-builtin-recipe" data-id="' + r.id + '">' +
        '<span class="recipe-kicker">' + esc(r.cat) + ' · 基础不辣</span>' +
        '<b>' + esc(r.name) + '</b>' +
        '<span class="recipe-nutrition">' + esc(rangeLine(r)) + '</span>' +
        '<span class="recipe-ingredients">' + esc(ingredients) + '</span>' +
        '</button><span class="recipe-arrow">›</span></div>';
    }).join('');
  }

  function openRecipeLibrary() {
    ui.recipeMode = false;
    ui.recipeCatalog = true;
    ui.search = '';
    ui.cat = '全部';
    openSheet(foodSheetHtml());
  }

  function openBuiltinRecipe(id) {
    var r = RECIPE_BY_ID[id];
    if (!r) return;
    var h = '<div class="sheet-h"><button class="icon-btn" data-act="open-recipe-library" aria-label="返回食谱库">‹</button>' +
      '<h3>' + esc(r.name) + '</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>' +
      '<div class="sheet-b">' +
      '<div class="recipe-detail-tags"><span class="tag g">' + esc(r.cat) + '</span><span class="tag">基础不辣</span><span class="tag">家常食材</span></div>' +
      '<div class="notice green"><b>' + esc(rangeLine(r)) + '</b><br>整份约 ' + r.totalG +
      'g。数值按食材表估算并留出浮动，实际取决于品牌、油量和份量。</div>' +
      '<div class="sec-title">食材</div><div class="recipe-ingredient-list">' +
      r.items.map(function (it) {
        var f = getFood(it.id);
        return '<div class="recipe-ingredient"><span>' + esc(f ? f.name : '食材') + '</span><b>' + it.g + 'g</b></div>';
      }).join('') +
      '</div><div class="sec-title">做法</div><p class="recipe-method">' + esc(r.method) + '</p>' +
      '<div class="notice">默认不辣。想吃辣，盛出后按自己的耐受单独加少量辣椒或辣酱；不要为了调味多放油。</div>' +
      '</div><div class="sheet-f recipe-meal-bar">' +
      ['breakfast', 'lunch', 'dinner', 'snack'].map(function (m) {
        return '<button class="btn btn-line" data-act="pick-builtin" data-id="' + r.id + '" data-meal="' + m + '">记入' + MEALS[m] + '</button>';
      }).join('') +
      '</div>';
    openSheet(h);
  }

  function kcalBars() {
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var d = E.addDays(E.today(), -i);
      var t = E.dayTotals(readLog(d), getFood);
      days.push({ d: d, kcal: t.kcal, p: t.p });
    }
    var max = Math.max(state.goals.kcal * 1.25, Math.max.apply(null, days.map(function (x) { return x.kcal; })) || 1);
    var h = '<div class="bars">';
    days.forEach(function (x) {
      var hh = Math.max(3, Math.round((x.kcal / max) * 84));
      h += '<div class="b"><i class="' + (x.kcal > state.goals.kcal * 1.08 ? 'over' : '') + '" style="height:' + hh + 'px"></i>' +
        '<span>' + E.parseDay(x.d).getMonth() + 1 + '/' + E.parseDay(x.d).getDate() + '</span></div>';
    });
    h += '</div><div class="legend"><span><i style="background:#cfe3d8"></i>达标区间</span><span><i style="background:#f3d9d3"></i>超出目标</span></div>';
    return h;
  }

  function reportCard(showButton) {
    var rev = state.review;
    var h = '<div class="card"><div class="card-h"><h3>本周回顾</h3><span class="sub">' + (rev ? rev.range[0] + ' ~ ' + rev.range[1] : '尚未生成') + '</span></div>';
    if (!rev) {
      h += '<p class="tiny">记录满 5 天后，点下面按钮，系统会根据你的体重、热量、肿胀天数自动判断该加量还是该退一档。</p>';
    } else {
      var m = rev.metrics;
      h += '<div class="kv" style="margin-bottom:12px">' +
        '<div class="k"><b>' + m.loggedDays + ' 天</b><span>有效记录</span></div>' +
        '<div class="k"><b>' + (m.avgKcal || '—') + '</b><span>平均热量</span></div>' +
        '<div class="k"><b>' + (m.avgSteps || '—') + '</b><span>平均步数</span></div>' +
        '<div class="k"><b>' + m.swellDays + ' 天</b><span>肿胀天数</span></div>' +
        '</div>';
      if (rev.adjustments.length) {
        h += '<div class="sec-title">自动调整</div>';
        rev.adjustments.forEach(function (a) {
          h += '<div class="list-item"><div class="t">调整</div><div class="c"><b>' + a.label + '：' + a.from + ' → ' + a.to + '</b><p>' + esc(a.reason) + '</p></div></div>';
        });
      } else {
        h += '<div class="notice green">本次无需调整，保持当前目标。</div>';
      }
      h += '<div class="sec-title">建议</div>';
      rev.suggestions.forEach(function (s) { h += '<div class="notice" style="margin-bottom:8px">' + esc(s) + '</div>'; });
    }
    if (showButton) h += '<button class="btn btn-ghost" style="margin-top:12px" data-act="run-review">立即生成回顾并应用</button>';
    h += '</div>';
    return h;
  }

  // ── 调整（规则中心）─────────────────────────────────────
  function viewAdapt() {
    var r = state.rules;
    var h = '<div class="datebar"><div class="d">自动调整与依据</div>' +
      '<div class="nav"><button data-act="tab" data-tab="home" aria-label="返回首页">‹</button></div></div>';
    h += '<div class="card"><div class="card-h"><h3>它是怎么自己调整的</h3></div>' +
      '<p class="tiny">每周（或你点「立即回顾」时）读一次最近 7 天的记录，按下面的规则改目标。所有改动都会留痕，可回看、可手动改回。</p>' +
      '<div class="hr"></div>' +
      '<div class="list-item" style="border-top:0"><div class="t">规则1</div><div class="c"><b>体重不降 → 热量 −' + r.kcalAdjustStep + ' kcal</b><p>记录 ≥5 天且体重一周几乎不动</p></div></div>' +
      '<div class="list-item"><div class="t">规则2</div><div class="c"><b>掉太快 → 热量 +' + r.kcalAdjustStep + ' kcal</b><p>每周降幅超过 ' + r.maxWeeklyLossPct + '%，防止掉肌肉</p></div></div>' +
      '<div class="list-item"><div class="t">规则3</div><div class="c"><b>肿胀 ≥' + r.swellingDaysThreshold + ' 天 → 步数上限 −' + r.stepsAdjustPct + '%</b><p>膝盖优先，先退量再加练</p></div></div>' +
      '<div class="list-item"><div class="t">规则4</div><div class="c"><b>7 天无肿且疼痛 ≤3 → 步数上限 +' + r.stepsAdjustPct + '%</b><p>缓慢加量，一次只加一档</p></div></div>' +
      '<div class="list-item"><div class="t">规则5</div><div class="c"><b>腰痛 ≥' + r.backPainDaysThreshold + ' 天且平均 ≥' + r.backPainLevel + ' 分 → 转「仅核心」</b><p>暂停下肢负重与弯腰类训练，只做核心等长 + 散步</p></div></div>' +
      '<div class="list-item"><div class="t">规则6</div><div class="c"><b>蛋白达标 <3 天 → 蛋白目标 +5g</b><p>上限 ' + r.proteinCap + 'g</p></div></div>' +
      '</div>';

    h += '<div class="card"><div class="card-h"><h3>当前目标</h3><span class="sub">' + (state.autoGoals ? '自适应开启' : '手动模式') + '</span></div>' +
      '<div class="kv">' +
      '<div class="k"><b>' + state.goals.kcal + '</b><span>热量 kcal</span></div>' +
      '<div class="k"><b>' + state.goals.protein + '</b><span>蛋白 g</span></div>' +
      '<div class="k"><b>' + state.goals.carbs + '</b><span>碳水 g</span></div>' +
      '<div class="k"><b>' + state.goals.fat + '</b><span>脂肪 g</span></div>' +
      '<div class="k"><b>' + fmt(state.walk.capSteps) + '</b><span>步数上限</span></div>' +
      '<div class="k"><b>' + fmt(state.walk.triggerSteps) + '</b><span>发炎阈值</span></div>' +
      '<div class="k"><b>' + (state.trainingMode || '常规') + '</b><span>训练模式</span></div>' +
      '</div></div>';

    h += '<div class="card"><div class="card-h"><h3>自动校准</h3><span class="sub">用真实数据检验病情假设</span></div>' +
      '<p class="tiny" style="margin-bottom:10px">如果身体实际表现和初始健康假设对不上（例如不能多走，却 28 天一次没肿），系统会提示修正，而不是一直按旧假设走。</p>';
    var rc = E.reconcile(state, getFood);
    rc.items.forEach(function (it) {
      var cls = it.level === 'ok' ? 'notice green' : it.level === 'up' ? 'notice green' : it.level === 'down' ? 'notice red' : 'notice';
      h += '<div class="' + cls + '" style="margin-bottom:8px">' + esc(it.text) + '</div>';
      if (it.auto) {
        h += '<button class="btn btn-ghost btn-sm" style="margin-bottom:10px" data-act="apply-cap" data-to="' + it.auto.to + '">应用：上限提到 ' + it.auto.to + ' 步</button>';
      }
    });
    h += '</div>';

    h += '<div class="card"><div class="card-h"><h3>调整历史</h3><span class="sub">' + state.history.length + ' 条</span></div>';
    if (!state.history.length) h += '<div class="empty">还没有调整记录。记录满 5 天后会自动生成第一次。</div>';
    else {
      state.history.slice().reverse().slice(0, 30).forEach(function (x) {
        h += '<div class="list-item"><div class="t">' + x.date.slice(5) + '</div><div class="c"><b>' + esc(x.label) + '：' + x.from + ' → ' + x.to + '</b><p>' + esc(x.reason) + '</p></div></div>';
      });
    }
    h += '<button class="btn btn-ghost" style="margin-top:12px" data-act="run-review">立即生成回顾并应用</button></div>';

    h += '<div class="card"><div class="card-h"><h3>规则参数</h3><span class="sub">可改，改完生效</span></div>' +
      '<p class="tiny" style="margin-bottom:10px">下面是 JSON。想更保守就把 maxWeeklyLossPct 调小、swellingDaysThreshold 调到 2。</p>' +
      '<textarea class="input" id="rulesJson" spellcheck="false">' + esc(JSON.stringify(state.rules, null, 2)) + '</textarea>' +
      '<button class="btn" style="margin-top:10px" data-act="save-rules">保存规则</button></div>';

    h += '<div class="card"><div class="card-h"><h3>依据与证据</h3><span class="sub">哪些有文献，哪些是经验</span></div>' +
      '<p class="tiny" style="margin-bottom:10px">标「经验值」的条目没有高质量文献支持，是保守的默认设定，医生一句话就可以推翻它。</p>';
    (window.EVIDENCE || []).forEach(function (it) {
      var cls = it.strength === '高' ? 'g' : it.strength === '中' || it.strength === '中高' ? '' : 'w';
      h += '<div class="ev"><div class="ev-h"><span class="tag ' + cls + '">' + esc(it.strength) + '</span><b>' + esc(it.title) + '</b></div>' +
        '<p class="ev-c">' + esc(it.claim) + '</p>' +
        '<p class="ev-s">来源：' + esc(it.source) + (it.url ? ' · ' + it.url : '') + '</p></div>';
    });
    h += '</div>';

    return h;
  }

  // ── 设置 ────────────────────────────────────────────────
  function viewSettings() {
    var p = state.profile;
    var h = '';
    h += '<div class="card"><div class="card-h"><h3>自动调整与依据</h3><span class="sub">规则 · 校准 · 证据</span></div>' +
      '<p class="tiny" style="margin-bottom:10px">每周自动调整目标、28 天病情校准、每条规则的证据强度，都在这里。</p>' +
      '<button class="btn btn-ghost" data-act="tab" data-tab="adapt">打开</button></div>';
    h += '<div class="card"><div class="card-h"><h3>个人档案</h3></div>' +
      '<div class="field"><label>昵称（可选）</label><input class="input" id="pName" value="' + esc(p.name || '') + '" placeholder="—"></div>' +
      '<div class="grid2">' +
      '<div class="field"><label>性别</label><select class="input" id="pSex"><option value="female"' + (p.sex === 'female' ? ' selected' : '') + '>女</option><option value="male"' + (p.sex === 'male' ? ' selected' : '') + '>男</option></select></div>' +
      '<div class="field"><label>年龄</label><input class="input" id="pAge" type="number" inputmode="numeric" value="' + p.age + '"></div>' +
      '<div class="field"><label>身高 cm</label><input class="input" id="pHeight" type="number" inputmode="numeric" value="' + p.heightCm + '"></div>' +
      '<div class="field"><label>当前体重 kg</label><input class="input" id="pWeight" type="number" step="0.1" inputmode="decimal" value="' + p.weightKg + '"></div>' +
      '<div class="field"><label>目标体重 kg</label><input class="input" id="pTarget" type="number" step="0.1" inputmode="decimal" value="' + p.targetWeightKg + '"></div>' +
      '<div class="field"><label>活动水平</label><select class="input" id="pActivity">' +
      Object.keys(E.ACTIVITY).map(function (k) {
        return '<option value="' + k + '"' + (p.activity === k ? ' selected' : '') + '>' + E.ACTIVITY[k].label + '</option>';
      }).join('') + '</select></div>' +
      '</div>' +
      '<div class="field"><label>膝盖情况</label><select class="input" id="pKnee">' +
      '<option value="meniscus"' + (p.knee === 'meniscus' ? ' selected' : '') + '>半月板损伤</option>' +
      '<option value="patella"' + (p.knee === 'patella' ? ' selected' : '') + '>髌骨软化 / 髌股疼痛</option>' +
      '<option value="oa"' + (p.knee === 'oa' ? ' selected' : '') + '>骨性关节炎</option>' +
      '<option value="other"' + (p.knee === 'other' ? ' selected' : '') + '>其他 / 不确定</option>' +
      '</select></div>' +
      '<div class="grid2">' +
      '<div class="field"><label>腰部情况</label><select class="input" id="pLumbar">' +
      '<option value="none"' + (p.lumbar === 'none' ? ' selected' : '') + '>没问题</option>' +
      '<option value="strain"' + (p.lumbar === 'strain' ? ' selected' : '') + '>腰肌劳损</option>' +
      '<option value="herniation"' + (p.lumbar === 'herniation' ? ' selected' : '') + '>腰椎间盘突出</option>' +
      '<option value="both"' + (!p.lumbar || p.lumbar === 'both' ? ' selected' : '') + '>腰突 + 腰肌劳损</option>' +
      '</select></div>' +
      '<div class="field"><label>是否干体力活</label><select class="input" id="pLabor">' +
      '<option value="1"' + (p.labor ? ' selected' : '') + '>经常</option>' +
      '<option value="0"' + (p.labor ? '' : ' selected') + '>不干</option>' +
      '</select></div>' +
      '</div>' +
      '<div class="field"><label>膝关节有「交锁、卡住伸不直、打软腿」</label><div class="seg">' +
      '<button class="' + (p.hasLocking ? '' : 'on') + '" data-act="locking" data-v="0">没有</button>' +
      '<button class="' + (p.hasLocking ? 'on' : '') + '" data-act="locking" data-v="1">有</button></div>' +
      '<p class="tiny" style="margin-top:6px">选「有」时，App 会一直提示先看骨科，不建议负重训练。</p></div>' +
      '<button class="btn" data-act="save-profile">保存并重新计算目标</button></div>';

    h += '<div class="card"><div class="card-h"><h3>走路预算</h3></div>' +
      '<p class="tiny" style="margin-bottom:10px">填「走多少步第二天会肿」。上限会自动设成它的 65%，之后由系统按 10% 经验规则调整。</p>' +
      '<div class="field"><label>发炎阈值：步 / 天</label><input class="input" id="wTrigger" type="number" step="500" inputmode="numeric" value="' + state.walk.triggerSteps + '"></div>' +
      '<div class="field"><label>当前上限：步 / 天</label><input class="input" id="wCap" type="number" step="100" inputmode="numeric" value="' + state.walk.capSteps + '"></div>' +
      '<button class="btn" data-act="save-walk">保存</button></div>';

    var med = state.medical || { forbidden: [], recommended: [] };
    var forb = med.forbidden || [], rec = med.recommended || [];
    h += '<div class="card"><div class="card-h"><h3>诊断与医嘱</h3><span class="sub">优先级最高</span></div>' +
      '<p class="tiny" style="margin-bottom:12px">把医生说的话录进来。医生禁止的动作会从训练计划里自动剔除，助手回答时也会带上这些限制。</p>' +
      '<div class="grid2">' +
      '<div class="field"><label>膝关节诊断程度</label><input class="input" id="medKnee" value="' + esc(med.kneeGrade || '') + '" placeholder="填写医生给出的诊断"></div>' +
      '<div class="field"><label>腰椎节段</label><input class="input" id="medLumbar" value="' + esc(med.lumbarLevel || '') + '" placeholder="填写医生给出的节段"></div>' +
      '</div>' +
      '<div class="field"><label>医生明确禁止（可多选）</label><div class="chips" style="flex-wrap:wrap">' +
      Object.keys(FORBID).map(function (k) {
        return '<button class="chip ' + (forb.indexOf(k) >= 0 ? 'on' : '') + '" data-act="med-forbid" data-v="' + k + '">' + FORBID[k] + '</button>';
      }).join('') +
      '</div></div>' +
      '<div class="field"><label>医生建议做（可多选）</label><div class="chips" style="flex-wrap:wrap">' +
      Object.keys(RECOMMEND).map(function (k) {
        return '<button class="chip ' + (rec.indexOf(k) >= 0 ? 'on' : '') + '" data-act="med-rec" data-v="' + k + '">' + RECOMMEND[k] + '</button>';
      }).join('') +
      '</div></div>' +
      '<div class="field"><label>医嘱备注</label><textarea class="input" id="medNote" style="min-height:72px" placeholder="例如：医生说三个月内不要蹲到底，可以游泳">' + esc(med.note || '') + '</textarea></div>' +
      '<div class="field"><label>下次复诊日期</label><input class="input" id="medVisit" type="date" value="' + esc(med.nextVisit || '') + '"></div>' +
      '<button class="btn" data-act="save-med">保存医嘱</button></div>';

    var dietKeySaved = !!readDietAiKey();
    h += '<div class="card"><div class="card-h"><h3>DeepSeek 饮食分析</h3><span class="sub">' +
      (dietKeySaved ? 'Key 已保存' : 'Key 未保存') + '</span></div>' +
      '<p class="tiny" style="margin-bottom:12px">这里的 Key 只用于「今日 → AI 分析今日饮食」。它单独保存在当前浏览器 localStorage，不写进站点代码、导出备份或本站服务器；点击分析时只随请求发送给 DeepSeek API。</p>' +
      '<div class="field"><label>DeepSeek API Key</label><input class="input" id="dietAiKey" type="password" autocomplete="new-password" spellcheck="false" placeholder="' +
      (dietKeySaved ? '已保存；输入新 Key 可替换' : 'sk-...') + '"></div>' +
      '<button class="btn" data-act="save-diet-ai-key">' + (dietKeySaved ? '替换并保存 Key' : '保存 Key') + '</button>' +
      (dietKeySaved ? '<button class="btn btn-line" style="margin-top:10px" data-act="clear-diet-ai-key">清除 DeepSeek Key</button>' : '') +
      '<p class="tiny" style="margin-top:10px">模型固定为 <b>deepseek-flash</b>，接口为 DeepSeek 的 OpenAI 兼容聊天接口。Key 无效、余额不足、网络失败或跨域被拦时，今日页面会显示明确错误。</p>' +
      '<button class="btn btn-ghost" style="margin-top:10px" data-act="tab" data-tab="today">去 AI 分析今日饮食</button></div>';

    var ai = state.ai || {};
    var presetKey = '';
    Object.keys(AI_PRESETS).forEach(function (k) { if (AI_PRESETS[k].endpoint === ai.endpoint) presetKey = k; });
    h += '<div class="card"><div class="card-h"><h3>大模型问答</h3><span class="sub">' + (aiOn() ? '已开启' : '未开启') + '</span></div>' +
      '<p class="tiny" style="margin-bottom:12px">配置后，点右下角「问」，会先给离线回答，再调用模型补充。Key 只存在这台设备。</p>' +
      '<div class="field"><label>服务商（选一个自动填）</label><select class="input" id="aiPreset">' +
      '<option value="">自定义</option>' +
      Object.keys(AI_PRESETS).map(function (k) {
        return '<option value="' + k + '"' + (presetKey === k ? ' selected' : '') + '>' + AI_PRESETS[k].label + '</option>';
      }).join('') +
      '</select></div>' +
      '<div class="field"><label>接口地址（OpenAI 兼容）</label><input class="input" id="aiEndpoint" value="' + esc(ai.endpoint || '') + '" placeholder="https://.../chat/completions"></div>' +
      '<div class="field"><label>API Key</label><input class="input" id="aiKey" type="password" autocomplete="off" value="' + esc(ai.key || '') + '" placeholder="sk-..."></div>' +
      '<div class="field"><label>模型名</label><input class="input" id="aiModel" value="' + esc(ai.model || '') + '" placeholder="deepseek-chat"></div>' +
      '<div class="grid2"><button class="btn btn-ghost" data-act="test-ai">测试连接</button><button class="btn" data-act="save-ai">保存</button></div>' +
      '<p class="tiny" style="margin-top:10px">⚠️ 国内多数接口不允许浏览器直连（CORS）。「测试连接」若报 <b>Failed to fetch</b>，说明被拦住了，需要一层中转，见 README。</p>' +
      (aiOn() ? '<button class="btn btn-line" style="margin-top:10px" data-act="clear-ai">关闭并清除 Key</button>' : '') +
      '</div>';

    h += '<div class="card"><div class="card-h"><h3>数据</h3></div>' +
      '<div class="grid2"><button class="btn btn-ghost" data-act="export">导出备份</button>' +
      '<button class="btn btn-ghost" data-act="import">导入备份</button></div>' +
      '<p class="tiny" style="margin-top:10px">数据只存在这台手机的浏览器里，不上传任何服务器。换手机或清缓存前，先导出一次。</p>' +
      '<button class="btn btn-danger" style="margin-top:12px" data-act="reset">清空全部数据</button></div>';

    h += '<div class="card"><div class="card-h"><h3>安装到桌面</h3></div>' +
      '<p class="tiny" style="margin-bottom:10px">装好后从桌面图标打开，全屏、离线可用。安卓 Chrome：菜单 →「安装应用」或「添加到主屏幕」。</p>' +
      '<button class="btn" data-act="install">安装</button></div>';

    h += '<div class="card"><div class="card-h"><h3>关于</h3><span class="sub">v' + CHANGELOG[0].v + '</span></div>' +
      CHANGELOG.map(function (c) {
        return '<div class="list-item" style="border-top:0"><div class="t">v' + c.v + '</div><div class="c"><b>' + c.d + '</b><p>' + c.items.join(' · ') + '</p></div></div>';
      }).join('') +
      '<div class="hr"></div><p class="tiny">本工具用于自我记录与趋势判断，不能替代医生诊断。出现交锁、打软腿、明显肿胀请就医。</p></div>';
    return h;
  }

  // ── 食物弹层 ────────────────────────────────────────────
  function openSheet(html) {
    var s = $('#sheet');
    s.innerHTML = '<div class="sheet-panel">' + html + '</div>';
    s.classList.remove('hidden');
    s.onclick = function (ev) {
      if (ev.target === s) closeSheet();
    };
  }
  function closeSheet() {
    var s = $('#sheet');
    s.classList.add('hidden');
    s.innerHTML = '';
    ui.picked = null;
  }

  function openFoodSheet(meal, recipeMode) {
    ui.meal = meal;
    ui.recipeMode = !!recipeMode;
    ui.recipeCatalog = false;
    ui.search = '';
    ui.cat = '全部';
    ui.picked = null;
    openSheet(foodSheetHtml());
    setTimeout(function () {
      var i = $('#foodSearch');
      if (i) i.focus();
    }, 120);
  }

  function foodSheetHtml() {
    var title = ui.recipeMode ? '选择食材' : ui.recipeCatalog ? '精选食谱' : ('添加到' + MEALS[ui.meal]);
    var cats = ui.recipeMode ? ['全部', '收藏'].concat(CATS) :
      ui.recipeCatalog ? ['全部'].concat(RECIPE_CATS) :
        ['全部', '我的菜谱', '收藏'].concat(CATS);
    var h = '<div class="sheet-h"><h3>' + title + '</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>';
    h += '<div class="sheet-b">';
    if (!ui.recipeMode && !ui.recipeCatalog) {
      var rn = (state.recipes || []).length;
      h += '<div class="recipe-bar">' +
        '<button class="rb-main" data-act="open-recipes"><b>我的菜谱</b><span>' +
        (rn ? rn + ' 道 · 点一下就能记' : '把常做的菜存进来，热量自动算') + '</span></button>' +
        '<button class="rb-add" data-act="new-recipe">＋ 新建</button></div>' +
        '<button class="btn btn-ghost" style="margin-bottom:12px" data-act="open-photo">📷 拍照识别这道菜（会自动标出是不是菜谱里的）</button>';
    }
    h += '<div class="searchwrap">' +
      '<input class="input" id="foodSearch" placeholder="' +
      (ui.recipeCatalog ? '搜菜名或食材，如：虾仁、豆腐' : '搜食物，如：鸡蛋、米饭、三文鱼') +
      '" value="' + esc(ui.search) + '">' +
      '<div class="chips" id="catChips">' + cats.map(function (c) {
        return '<button class="chip ' + (ui.cat === c ? 'on' : '') + '" data-act="cat" data-v="' + c + '">' + c + '</button>';
      }).join('') + '</div></div>' +
      '<div id="foodList">' + foodListHtml() + '</div>' +
      (ui.recipeCatalog ? '' :
        '<button class="btn btn-line" style="margin-top:14px" data-act="custom-food">＋ 自定义单个食物（酱料、饮料等）</button>') +
      '</div>';
    return h;
  }

  function foodListHtml() {
    if (ui.recipeCatalog) return recipeCatalogHtml();
    if (ui.cat === '我的菜谱') return recipeListHtml();
    var q = ui.search.trim().toLowerCase();
    var list = FOODS.slice();
    if (ui.cat === '收藏') list = list.filter(function (f) { return state.favorites.indexOf(f.id) >= 0; });
    else if (ui.cat !== '全部') list = list.filter(function (f) { return f.cat === ui.cat; });
    if (q) list = list.filter(function (f) { return f.name.toLowerCase().indexOf(q) >= 0; });
    list = list.slice(0, 60);
    if (!list.length) return '<div class="empty">没找到，试试换个词，或用下面的「自定义单个食物」。</div>';
    return list.map(function (f) {
      var fav = state.favorites.indexOf(f.id) >= 0;
      return '<div class="food-item"><div class="fi"><b>' + esc(f.name) + '</b>' +
        '<span>' + f.kcal + ' kcal · 蛋白 ' + f.p + 'g / 100g</span></div>' +
        '<button class="add" data-act="pick" data-id="' + f.id + '">+</button>' +
        '<button class="add" data-act="fav" data-id="' + f.id + '" style="background:' + (fav ? '#fdf3e0' : '#f1f5f2') + ';color:' + (fav ? '#c1861a' : '#c2cec8') + '">' + (fav ? '★' : '☆') + '</button></div>';
    }).join('');
  }

  function openPortion(id) {
    var f = getFood(id);
    if (!f) return;
    ui.picked = id;
    ui.pickedG = (f.portions[0] && f.portions[0].g) || 100;
    var h = '<div class="sheet-h"><h3>' + esc(f.name) + '</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>' +
      '<div class="sheet-b">' +
      '<p class="tiny">每 100g：' + f.kcal + ' kcal · 蛋白 ' + f.p + 'g · 碳水 ' + f.c + 'g · 脂肪 ' + f.f + 'g</p>' +
      '<div class="sec-title">选份量</div><div class="portion" id="portionChips">' +
      (f.portions.length ? f.portions.map(function (p) {
        return '<button class="p ' + (p.g === ui.pickedG ? 'on' : '') + '" data-act="portion" data-g="' + p.g + '">' + p.label + ' · ' + p.g + 'g</button>';
      }).join('') : '') +
      '</div>' +
      '<div class="field"><label>或者直接填克数</label><input class="input" id="gramInput" type="number" inputmode="decimal" min="1" value="' + ui.pickedG + '"></div>' +
      '<div class="notice green" id="kcalPreview">' + kcalPreview(f, ui.pickedG) + '</div>' +
      '</div>' +
      '<div class="sheet-f"><button class="btn btn-line" data-act="back-to-list" style="flex:0 0 88px">返回</button>' +
      '<button class="btn" data-act="confirm-add">加入' + MEALS[ui.meal] + '</button></div>';
    openSheet(h);
    setTimeout(function () {
      var g = $('#gramInput');
      if (g) g.addEventListener('input', function () {
        ui.pickedG = Math.max(1, +g.value || 0);
        $$('#portionChips .p').forEach(function (b) { b.classList.toggle('on', +b.getAttribute('data-g') === ui.pickedG); });
        var pv = $('#kcalPreview');
        if (pv) pv.textContent = kcalPreview(getFood(ui.picked), ui.pickedG);
      });
    }, 50);
  }

  function kcalPreview(f, g) {
    if (!f) return '';
    var k = g / 100;
    return '这份约 ' + Math.round(f.kcal * k) + ' kcal · 蛋白 ' + (f.p * k).toFixed(1) + 'g · 碳水 ' + (f.c * k).toFixed(1) + 'g · 脂肪 ' + (f.f * k).toFixed(1) + 'g';
  }

  function openCustomFood() {
    var h = '<div class="sheet-h"><h3>自定义食物</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>' +
      '<div class="sheet-b">' +
      '<p class="tiny" style="margin-bottom:12px">按包装上的营养成分表填「每 100g」的数值。</p>' +
      '<div class="field"><label>名称</label><input class="input" id="cfName" placeholder="例如：妈妈做的番茄炒蛋"></div>' +
      '<div class="grid2"><div class="field"><label>热量 kcal /100g</label><input class="input" id="cfKcal" type="number" inputmode="decimal"></div>' +
      '<div class="field"><label>蛋白 g /100g</label><input class="input" id="cfP" type="number" inputmode="decimal"></div>' +
      '<div class="field"><label>碳水 g /100g</label><input class="input" id="cfC" type="number" inputmode="decimal"></div>' +
      '<div class="field"><label>脂肪 g /100g</label><input class="input" id="cfF" type="number" inputmode="decimal"></div></div>' +
      '<div class="field"><label>这次吃了多少 g</label><input class="input" id="cfG" type="number" inputmode="decimal" value="100"></div>' +
      '</div><div class="sheet-f"><button class="btn btn-line" data-act="back-to-list" style="flex:0 0 88px">返回</button>' +
      '<button class="btn" data-act="confirm-custom">保存并加入</button></div>';
    openSheet(h);
  }

  // ── 助手（离线数据智能 + 可选 AI）──────────────────────
  function aiOn() {
    var a = state.ai || {};
    return !!(a.endpoint && a.key);
  }

  function buildCtx() {
    var log = readLog(E.today());
    var totals = E.dayTotals(log, getFood);
    var sc = E.scoreDay(totals, state.goals, log);
    var ws = (state.weighIns || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var slope = 0;
    if (ws.length >= 2) {
      var a = ws[Math.max(0, ws.length - 4)], b = ws[ws.length - 1];
      var gap = Math.max(1, E.daysBetween(a.date, b.date));
      slope = Math.round(((b.kg - a.kg) / gap) * 7 * 10) / 10;
    }
    var P = window.PLAN || {};
    var list = sessionsOf(state.trainingMode || '常规');
    var rot = rotationState();
    var tp = list.length ? list[rot.idx % list.length] : {};
    var exs = (tp.ex || []).map(function (id) { return (P.EX || {})[id]; }).filter(Boolean);

    var weekLogged = 0, weekSwell = 0, weekSessions = 0;
    for (var wi = 0; wi < 7; wi++) {
      var wd = E.addDays(E.today(), -wi);
      var wl = state.logs[wd];
      if (!wl) continue;
      if (loggedDay(wd)) weekLogged++;
      if (wl.swollen) weekSwell++;
    }
    (state.rotation && state.rotation.sessions || []).forEach(function (s) {
      if (E.daysBetween(s.date, E.today()) >= 0 && E.daysBetween(s.date, E.today()) < 7) weekSessions++;
    });
    return {
      goals: state.goals, totals: totals, log: log, walk: state.walk,
      trainingMode: state.trainingMode || '常规', score: sc.score, review: state.review,
      profile: state.profile,
      medical: state.medical || {},
      week: { logged: weekLogged, swell: weekSwell, sessions: weekSessions },
      weight: { now: state.profile.weightKg, target: state.profile.targetWeightKg, slope: slope },
      planToday: { title: tp.title || '休息', min: tp.min || 0, ex: exs }
    };
  }

  function chatHtml() {
    var list = ui.chat || [];
    if (!list.length) return '<div class="msg ai">我会根据你今天的饮食、疼痛和训练记录来回答，给出今天能直接照着做的安排。</div>';
    return list.map(function (m) {
      return '<div class="msg ' + m.role + '">' + esc(m.text) + '</div>';
    }).join('');
  }

  function renderChat() {
    var box = $('#chatBox');
    if (!box) return;
    box.innerHTML = chatHtml();
    box.scrollTop = box.scrollHeight;
  }

  function openCoach() {
    var h = '<div class="sheet-h"><h3>健康助手' +
      (aiOn() ? ' <span class="ai-dot" title="已连接模型"></span>' : '') +
      '</h3><button class="icon-btn" data-act="close-sheet">✕</button></div>' +
      '<div class="sheet-b">' +
      '<div class="chat" id="chatBox">' + chatHtml() + '</div>' +
      '<div class="quick-row">' + ((window.Coach && Coach.QUICK) || []).map(function (k) {
        return '<button class="quick" data-act="coach-quick" data-q="' + esc(k) + '">' + esc(k) + '</button>';
      }).join('') + '</div>' +
      '<div class="chat-in"><input class="input" id="coachInput" placeholder="比如：今天还差什么？"><button data-act="coach-send">发送</button></div>' +
      '<div class="grid2" style="margin-top:10px">' +
      '<button class="btn btn-ghost" data-act="coach-copy">复制带数据的提问</button>' +
      '<button class="btn btn-ghost" data-act="coach-share">分享到豆包 / DeepSeek</button>' +
      '</div>' +
      '</div>';
    openSheet(h);
    setTimeout(function () { var i = $('#coachInput'); if (i) i.focus(); }, 120);
  }

  /** 把之前的问答整理成模型能续上话的上下文（只取成功返回的 AI 回答） */
  function aiHistory() {
    var out = [];
    (ui.chat || []).forEach(function (m) {
      if (m.role === 'me') out.push({ role: 'user', content: m.text });
      else if (m.role === 'ai' && m.text.indexOf('【AI】') === 0) {
        out.push({ role: 'assistant', content: m.text.slice(4) });
      }
    });
    return out.slice(-6); // 最近 3 轮
  }

  function sendCoach(text) {
    text = String(text || '').trim();
    if (!text) return;
    ui.chat = ui.chat || [];
    ui.lastQ = text;
    var hist = aiHistory();
    ui.chat.push({ role: 'me', text: text });
    var ctx = buildCtx();
    var res = window.Coach ? Coach.answer(text, ctx) : { text: '助手模块未加载' };
    ui.chat.push({ role: 'ai', text: res.text });
    renderChat();
    var inp = $('#coachInput');
    if (inp) inp.value = '';

    if (!aiOn()) return;
    ui.chat.push({ role: 'sys', text: '正在问 AI…' });
    renderChat();
    askAI(text, ctx, hist).then(function (t) {
      ui.chat.pop();
      ui.chat.push({ role: 'ai', text: '【AI】' + t });
      renderChat();
    }).catch(function (e) {
      ui.chat.pop();
      ui.chat.push({ role: 'sys', text: 'AI 调用失败：' + e.message + '（已给出离线回答）' });
      renderChat();
    });
  }

  function copyText(t) {
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = t;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        toast('已复制，去豆包或 DeepSeek 粘贴');
      } catch (e) {
        toast('复制失败，请长按手动选择文字');
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t)
        .then(function () { toast('已复制，去豆包或 DeepSeek 粘贴'); })
        .catch(fallback);
    } else {
      fallback();
    }
  }

  function shareText(t) {
    if (navigator.share) {
      navigator.share({ title: '食纪 · 健康提问', text: t }).catch(function () { });
    } else {
      copyText(t);
    }
  }

  function askAI(question, ctx, history) {
    return new Promise(function (resolve, reject) {
      var ai = state.ai || {};
      if (!ai.endpoint || !ai.key) { reject(new Error('未配置接口')); return; }
      var sys = '你是一位严谨的运动康复与临床营养顾问。严格遵循用户消息里的「医生明确禁止」和「回答要求」，' +
        '不编造数字，不确定时直说。';
      var data = (window.Coach && Coach.buildPrompt)
        ? Coach.buildPrompt(question, ctx, 'auto')
        : ('问题：' + question);
      var msgs = [{ role: 'system', content: sys }];
      (history || []).forEach(function (h) {
        if (h && h.role && h.content) msgs.push({ role: h.role, content: h.content });
      });
      msgs.push({ role: 'user', content: data });
      fetch(ai.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ai.key },
        body: JSON.stringify({
          model: ai.model || 'gpt-4o-mini',
          messages: msgs,
          temperature: 0.4, max_tokens: 600
        })
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!c) throw new Error('返回格式不对');
        resolve(String(c).trim());
      }).catch(function (e) {
        reject(new Error(e.message === 'Failed to fetch' ? '网络或跨域被拦截' : e.message));
      });
    });
  }

  function readAiFields() {
    return {
      endpoint: ((($('#aiEndpoint') || {}).value) || '').trim(),
      key: ((($('#aiKey') || {}).value) || '').trim(),
      model: ((($('#aiModel') || {}).value) || '').trim()
    };
  }

  function testAI() {
    var ai = readAiFields();
    if (!ai.endpoint || !ai.key) { toast('先填接口地址和 Key'); return; }
    toast('正在测试连接…');
    fetch(ai.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ai.key },
      body: JSON.stringify({
        model: ai.model || 'gpt-4o-mini',
        messages: [{ role: 'user', content: '回复「收到」两个字' }],
        max_tokens: 12
      })
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      alert('✅ 连接成功\n\n模型返回：' + (c || '（空）') + '\n\n点「保存」即可开启。');
    }).catch(function (e) {
      var msg = e.message === 'Failed to fetch' ? '网络或跨域（CORS）被拦截' : e.message;
      alert('❌ 连接失败：' + msg + '\n\n如果是 CORS，需要一层中转，见 README 里的 Cloudflare Worker 方案。');
    });
  }

  // ── 首次引导 ────────────────────────────────────────────
  function openOnboarding() {
    var p = state.profile;
    var h = '<div class="sheet-h"><h3>先填 4 个数字</h3></div>' +
      '<div class="sheet-b">' +
      '<p class="tiny" style="margin-bottom:14px">据此算出你的热量和蛋白目标。以后可以在「我的」里改。</p>' +
      '<div class="grid2">' +
      '<div class="field"><label>身高 cm</label><input class="input" id="obH" type="number" inputmode="numeric" value="' + p.heightCm + '"></div>' +
      '<div class="field"><label>体重 kg</label><input class="input" id="obW" type="number" step="0.1" inputmode="decimal" value="' + p.weightKg + '"></div>' +
      '<div class="field"><label>年龄</label><input class="input" id="obA" type="number" inputmode="numeric" value="' + p.age + '"></div>' +
      '<div class="field"><label>目标体重 kg</label><input class="input" id="obT" type="number" step="0.1" inputmode="decimal" value="' + p.targetWeightKg + '"></div>' +
      '</div>' +
      '<div class="field"><label>走多少步，第二天膝盖会肿？</label><input class="input" id="obS" type="number" step="500" inputmode="numeric" value="6000"></div>' +
      '<div class="notice" style="margin-top:8px">不确定就填 6000，之后可以在「我的 → 走路预算」里改。上限会自动设成它的 65%。</div>' +
      '</div><div class="sheet-f"><button class="btn" data-act="finish-onboarding">开始使用</button></div>';
    openSheet(h);
  }

  // ── 动作处理 ────────────────────────────────────────────
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');

    switch (act) {
      case 'tab':
        ui.tab = btn.getAttribute('data-tab');
        render();
        break;
      case 'goto-settings':
        ui.tab = 'settings'; render();
        break;
      case 'prev-day':
        ui.date = E.addDays(ui.date, -1); render(); break;
      case 'next-day':
        if (ui.date < E.today()) ui.date = E.addDays(ui.date, 1);
        render(); break;

      case 'open-food':
        openFoodSheet(btn.getAttribute('data-meal')); break;
      case 'open-search': {
        var hr = new Date().getHours();
        openFoodSheet(hr < 10 ? 'breakfast' : hr < 15 ? 'lunch' : hr < 21 ? 'dinner' : 'snack');
        break;
      }
      case 'close-sheet':
        closeSheet(); break;
      case 'cat':
        ui.cat = btn.getAttribute('data-v');
        var list = $('#foodList');
        if (list) list.innerHTML = foodListHtml();
        $$('#catChips .chip').forEach(function (c) { c.classList.toggle('on', c.getAttribute('data-v') === ui.cat); });
        break;
      case 'pick':
        openPortion(btn.getAttribute('data-id')); break;
      case 'fav': {
        var id = btn.getAttribute('data-id');
        var i = state.favorites.indexOf(id);
        if (i >= 0) state.favorites.splice(i, 1); else state.favorites.push(id);
        save();
        btn.textContent = i >= 0 ? '☆' : '★';
        btn.style.background = i >= 0 ? '#f1f5f2' : '#fdf3e0';
        btn.style.color = i >= 0 ? '#c2cec8' : '#c1861a';
        break;
      }
      case 'portion':
        ui.pickedG = +btn.getAttribute('data-g');
        $$('#portionChips .p').forEach(function (b) { b.classList.toggle('on', +b.getAttribute('data-g') === ui.pickedG); });
        var gi = $('#gramInput'); if (gi) gi.value = ui.pickedG;
        var pv = $('#kcalPreview'); if (pv) pv.textContent = kcalPreview(getFood(ui.picked), ui.pickedG);
        break;
      case 'back-to-list':
        if (ui.recipeCatalog) openRecipeLibrary(); else openFoodSheet(ui.meal);
        break;
      case 'confirm-add': {
        if (!ui.picked) break;
        if (ui.recipeMode) {
          ui.recipeDraft.items.push({ id: ui.picked, g: ui.pickedG });
          ui.recipeMode = false;
          renderRecipeEditor();
          break;
        }
        var l = writeLog(ui.date);
        l.meals[ui.meal].push({ id: ui.picked, g: ui.pickedG });
        save(); closeSheet(); render();
        toast('已加入' + MEALS[ui.meal]);
        break;
      }
      case 'custom-food':
        openCustomFood(); break;
      case 'confirm-custom': {
        var nm = ($('#cfName') || {}).value || '';
        var kc = +($('#cfKcal') || {}).value || 0;
        if (!nm.trim()) { toast('先填个名字'); break; }
        var cf = {
          id: 'c' + Date.now(), name: nm.trim(), cat: '菜品', kcal: kc,
          p: +($('#cfP') || {}).value || 0, c: +($('#cfC') || {}).value || 0,
          f: +($('#cfF') || {}).value || 0, fiber: 0,
          portions: [{ label: '份', g: +($('#cfG') || {}).value || 100 }]
        };
        state.customFoods.push(cf);
        var gg = cf.portions[0].g;
        var lg = writeLog(ui.date);
        lg.meals[ui.meal].push({ id: cf.id, g: gg });
        save(); closeSheet(); render(); toast('已保存并加入');
        break;
      }
      case 'del-entry': {
        var m = btn.getAttribute('data-meal'), ix = +btn.getAttribute('data-i');
        var ll = writeLog(ui.date);
        ll.meals[m].splice(ix, 1);
        save(); render(); break;
      }
      case 'water': {
        var lg2 = writeLog(ui.date);
        lg2.water = Math.max(0, (lg2.water || 0) + (+btn.getAttribute('data-d')));
        save(); render(); break;
      }
      case 'swollen': {
        var lg3 = writeLog(ui.date);
        lg3.swollen = btn.getAttribute('data-v') === '1';
        save(); render(); break;
      }
      case 'labor': {
        var lg5 = writeLog(ui.date);
        lg5.labor = btn.getAttribute('data-v') === '1';
        save(); render(); break;
      }
      case 'training': {
        var lg4 = writeLog(ui.date);
        var v = btn.getAttribute('data-v');
        var idx = lg4.training.indexOf(v);
        if (idx >= 0) lg4.training.splice(idx, 1); else lg4.training.push(v);
        save(); render(); break;
      }
      case 'ex': {
        var lg7 = writeLog(E.today());
        lg7.done = lg7.done || [];
        var id7 = btn.getAttribute('data-id');
        var ix7 = lg7.done.indexOf(id7);
        if (ix7 >= 0) lg7.done.splice(ix7, 1); else lg7.done.push(id7);
        save(); render(); break;
      }
      case 'pick-session': {
        ui.sessionKey = btn.getAttribute('data-key') || null;
        render(); break;
      }
      case 'finish-session': {
        var fkey = btn.getAttribute('data-key');
        var flist = sessionsOf(state.trainingMode || '常规');
        var rot = rotationState();
        var fcur = null;
        flist.forEach(function (s) { if (s.key === fkey) fcur = s; });
        rot.sessions.push({ date: E.today(), key: fkey });
        var foundIdx = 0;
        flist.forEach(function (s, i) { if (s.key === fkey) foundIdx = i; });
        rot.idx = flist.length ? (foundIdx + 1) % flist.length : 0;

        var sm = null;
        if (window.Training && fcur) {
          sm = window.Training.sessionSummary(state, {
            date: E.today(), title: fcur.title, ex: fcur.ex, min: fcur.min
          }, window.PLAN || {});
        }

        var lg8 = writeLog(E.today());
        lg8.done = [];
        save();
        ui.sessionKey = null;
        render();
        if (sm) openSessionSummary(sm, flist[rot.idx]);
        else toast(flist.length ? '记下了。下次轮到「' + flist[rot.idx].title + '」' : '已记录');
        break;
      }
      case 'locking': {
        state.profile.hasLocking = btn.getAttribute('data-v') === '1';
        save(); render(); break;
      }
      case 'run-review': runReviewNow(); break;
      case 'save-weight': {
        var kg = +($('#wKg') || {}).value || 0;
        var waist = +($('#wWaist') || {}).value || 0;
        if (kg <= 0) { toast('体重填一下'); break; }
        var d = E.today();
        state.weighIns = state.weighIns.filter(function (w) { return w.date !== d; });
        state.weighIns.push({ date: d, kg: kg, waist: waist });
        state.profile.weightKg = kg;
        if (state.autoGoals) state.goals = E.computeGoals(state.profile, state.rules);
        save(); render(); toast('已记录 ' + kg + ' kg');
        break;
      }
      case 'save-profile': {
        var p = state.profile;
        p.name = ($('#pName') || {}).value || '';
        p.sex = ($('#pSex') || {}).value || 'female';
        p.age = +($('#pAge') || {}).value || 35;
        p.heightCm = +($('#pHeight') || {}).value || 165;
        p.weightKg = +($('#pWeight') || {}).value || 65;
        p.targetWeightKg = +($('#pTarget') || {}).value || 60;
        p.activity = ($('#pActivity') || {}).value || 'light';
        p.knee = ($('#pKnee') || {}).value || 'meniscus';
        p.lumbar = ($('#pLumbar') || {}).value || 'both';
        p.labor = (($('#pLabor') || {}).value || '1') === '1';
        state.goals = E.computeGoals(p, state.rules);
        state.autoGoals = true;
        save(); render(); toast('目标已重算：' + state.goals.kcal + ' kcal / 蛋白 ' + state.goals.protein + 'g');
        break;
      }
      case 'save-walk': {
        state.walk.triggerSteps = +($('#wTrigger') || {}).value || 6000;
        state.walk.capSteps = +($('#wCap') || {}).value || Math.round(state.walk.triggerSteps * 0.65);
        save(); render(); toast('已保存');
        break;
      }
      case 'save-rules': {
        try {
          var txt = ($('#rulesJson') || {}).value || '{}';
          var rj = JSON.parse(txt);
          state.rules = Object.assign({}, E.DEFAULT_RULES, rj);
          if (state.autoGoals) state.goals = E.computeGoals(state.profile, state.rules);
          save(); render(); toast('规则已保存');
        } catch (e) { toast('JSON 格式不对'); }
        break;
      }
      case 'open-coach': openCoach(); break;
      case 'coach-quick': sendCoach(btn.getAttribute('data-q')); break;
      case 'coach-send': {
        var ci = $('#coachInput');
        sendCoach(ci ? ci.value : '');
        break;
      }
      case 'coach-copy': {
        if (!window.Coach) break;
        copyText(Coach.buildPrompt(ui.lastQ || '今天的热量和训练该怎么调整？', buildCtx()));
        break;
      }
      case 'coach-share': {
        if (!window.Coach) break;
        shareText(Coach.buildPrompt(ui.lastQ || '今天的热量和训练该怎么调整？', buildCtx()));
        break;
      }
      case 'save-ai': {
        state.ai = readAiFields();
        save(); render();
        toast(aiOn() ? '已开启大模型问答' : '已保存（没填完整，保持离线）');
        break;
      }
      case 'save-diet-ai-key': {
        var newDietKey = (((($('#dietAiKey') || {}).value) || '')).trim();
        if (!newDietKey) { toast('先填写 DeepSeek API Key'); break; }
        if (!writeDietAiKey(newDietKey)) { toast('Key 保存失败：浏览器不允许使用本地存储'); break; }
        render();
        toast('DeepSeek API Key 已保存到当前浏览器');
        break;
      }
      case 'clear-diet-ai-key': {
        ui.dietAiSeq = (ui.dietAiSeq || 0) + 1;
        ui.dietAi = { loading: false, result: '', error: '' };
        if (!removeDietAiKey()) { toast('Key 清除失败：浏览器不允许使用本地存储'); break; }
        render();
        toast('DeepSeek API Key 已清除');
        break;
      }
      case 'analyze-diet':
        analyzeTodayDiet();
        break;
      case 'med-forbid': {
        var mv = btn.getAttribute('data-v');
        state.medical = state.medical || { forbidden: [], recommended: [] };
        state.medical.forbidden = state.medical.forbidden || [];
        var fi = state.medical.forbidden.indexOf(mv);
        if (fi >= 0) state.medical.forbidden.splice(fi, 1); else state.medical.forbidden.push(mv);
        save(); render(); break;
      }
      case 'med-rec': {
        var rv = btn.getAttribute('data-v');
        state.medical = state.medical || { forbidden: [], recommended: [] };
        state.medical.recommended = state.medical.recommended || [];
        var ri = state.medical.recommended.indexOf(rv);
        if (ri >= 0) state.medical.recommended.splice(ri, 1); else state.medical.recommended.push(rv);
        save(); render(); break;
      }
      case 'save-med': {
        state.medical = state.medical || { forbidden: [], recommended: [] };
        state.medical.kneeGrade = ((($('#medKnee') || {}).value) || '').trim();
        state.medical.lumbarLevel = ((($('#medLumbar') || {}).value) || '').trim();
        state.medical.note = ((($('#medNote') || {}).value) || '').trim();
        state.medical.nextVisit = ((($('#medVisit') || {}).value) || '').trim();
        save(); render();
        toast('医嘱已保存，训练计划已按禁忌调整');
        break;
      }
      case 'test-ai': testAI(); break;
      case 'clear-ai': {
        state.ai = { endpoint: '', key: '', model: '' };
        save(); render(); toast('已清除 Key，回到离线模式');
        break;
      }
      case 'new-recipe': openRecipeEditor(null); break;
      case 'new-recipe-named': openRecipeEditor(null, btn.getAttribute('data-name') || ''); break;
      case 'open-photo': openPhotoPicker(ui.meal || 'lunch'); break;
      case 'open-recipe-library': openRecipeLibrary(); break;
      case 'view-builtin-recipe': openBuiltinRecipe(btn.getAttribute('data-id')); break;
      case 'pick-builtin':
        ui.meal = btn.getAttribute('data-meal') || ui.meal || 'breakfast';
        ui.recipeCatalog = true;
        openPortion(btn.getAttribute('data-id'));
        break;
      case 'open-recipes': {
        ui.cat = '我的菜谱';
        ui.search = '';
        openSheet(foodSheetHtml());
        break;
      }
      case 'edit-recipe': openRecipeEditor(btn.getAttribute('data-id')); break;
      case 'pick-recipe': openPortion(btn.getAttribute('data-id')); break;
      case 'rec-add': openFoodSheet(ui.meal || 'lunch', true); break;
      case 'rec-del': {
        var rdi = +btn.getAttribute('data-i');
        if (ui.recipeDraft && ui.recipeDraft.items[rdi]) {
          ui.recipeDraft.items.splice(rdi, 1);
          renderRecipeEditor();
        }
        break;
      }
      case 'rec-save': {
        var rd = ui.recipeDraft;
        if (!rd) break;
        var nme = (((($('#recName') || {}).value) || '') || rd.name || '').trim();
        if (!nme) { toast('先给这道菜起个名字'); break; }
        if (!rd.items.length) { toast('至少加一样食材'); break; }
        var rc = computeRecipe(rd.items);
        var recipe = {
          id: rd.id || ('r' + Date.now()),
          name: nme,
          items: rd.items.map(function (x) { return { id: x.id, g: x.g }; }),
          totalG: rc.totalG,
          per100: rc.per100,
          updatedAt: E.today()
        };
        state.recipes = state.recipes || [];
        var ridx = -1;
        state.recipes.forEach(function (x, i) { if (x.id === recipe.id) ridx = i; });
        if (ridx >= 0) state.recipes[ridx] = recipe; else state.recipes.push(recipe);
        save();
        ui.recipeDraft = null;
        ui.recipeMode = false;
        closeSheet();
        render();
        toast('已保存「' + nme + '」，整份约 ' + rc.sum.kcal + ' kcal');
        break;
      }
      case 'cal-prev': {
        var cy = (ui.calY == null ? new Date().getFullYear() : ui.calY);
        var cm = (ui.calM == null ? new Date().getMonth() : ui.calM);
        var pd = new Date(cy, cm - 1, 1);
        ui.calY = pd.getFullYear(); ui.calM = pd.getMonth();
        render(); break;
      }
      case 'cal-next': {
        var cy2 = (ui.calY == null ? new Date().getFullYear() : ui.calY);
        var cm2 = (ui.calM == null ? new Date().getMonth() : ui.calM);
        var nd = new Date(cy2, cm2 + 1, 1);
        ui.calY = nd.getFullYear(); ui.calM = nd.getMonth();
        render(); break;
      }
      case 'day-detail': openDayDetail(btn.getAttribute('data-d')); break;
      case 'export': doExport(); break;
      case 'import': doImport(); break;
      case 'reset': {
        if (confirm('清空所有记录和设置？这个操作不能撤销。')) {
          localStorage.removeItem(KEY);
          state = E.defaultState(); state.onboarded = false;
          save(); render(); openOnboarding();
        }
        break;
      }
      case 'install': doInstall(); break;
      case 'finish-onboarding': {
        var pp = state.profile;
        pp.heightCm = +($('#obH') || {}).value || 165;
        pp.weightKg = +($('#obW') || {}).value || 65;
        pp.age = +($('#obA') || {}).value || 35;
        pp.targetWeightKg = +($('#obT') || {}).value || 60;
        state.walk.triggerSteps = +($('#obS') || {}).value || 6000;
        state.walk.capSteps = Math.round(state.walk.triggerSteps * 0.65 / 100) * 100;
        state.weighIns = [{ date: E.today(), kg: pp.weightKg, waist: 0 }];
        state.goals = E.computeGoals(pp, state.rules);
        state.onboarded = true;
        save(); closeSheet(); render();
        toast('目标：' + state.goals.kcal + ' kcal，蛋白 ' + state.goals.protein + 'g');
        break;
      }
      default: break;
    }
  });

  // 输入类（change 时保存，避免每敲一个字就重渲染）
  document.addEventListener('change', function (ev) {
    var el = ev.target;
    var act = el.getAttribute && el.getAttribute('data-act');
    if (!act) return;
    if (act === 'set-steps') {
      var l = writeLog(ui.date); l.steps = +el.value || 0; save();
      var t = E.dayTotals(l, getFood);
      if (l.steps > state.walk.capSteps * 1.2) toast('步数超上限，注意膝盖');
    } else if (act === 'set-note') {
      var l2 = writeLog(ui.date); l2.note = el.value; save();
    }
  });

  // 搜索与疼痛滑块
  document.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.id === 'foodSearch') {
      ui.search = el.value;
      var list = $('#foodList');
      if (list) list.innerHTML = foodListHtml();
    } else if (el.id === 'painRange') {
      var lab = $('#painVal');
      if (lab) lab.textContent = el.value;
    } else if (el.id === 'backRange') {
      var lab2 = $('#backVal');
      if (lab2) lab2.textContent = el.value;
    }
  });
  document.addEventListener('change', function (ev) {
    if (ev.target.id === 'painRange') {
      var l = writeLog(ui.date); l.pain = +ev.target.value || 0; save();
    } else if (ev.target.id === 'backRange') {
      var l2 = writeLog(ui.date); l2.backPain = +ev.target.value || 0; save();
    } else if (ev.target.id === 'aiPreset') {
      var k = ev.target.value;
      if (k && AI_PRESETS[k]) {
        var ep = $('#aiEndpoint'), md = $('#aiModel');
        if (ep) ep.value = AI_PRESETS[k].endpoint;
        if (md) md.value = AI_PRESETS[k].model;
      }
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.target && ev.target.id === 'coachInput' && ev.key === 'Enter') {
      ev.preventDefault();
      sendCoach(ev.target.value);
    }
  });

  // ── 回顾 ────────────────────────────────────────────────
  function applyAdjustments(list) {
    list.forEach(function (a) {
      if (a.field === 'kcal') {
        state.goals.kcal = a.to;
        state.goals.fat = Math.round((a.to * (state.rules.fatPct || 0.27)) / 9);
        state.goals.carbs = Math.max(60, Math.round((a.to - state.goals.protein * 4 - state.goals.fat * 9) / 4));
      } else if (a.field === 'protein') {
        state.goals.protein = a.to;
      } else if (a.field === 'capSteps') {
        state.walk.capSteps = a.to;
      } else if (a.field === 'trainingMode') {
        state.trainingMode = a.to;
      }
      state.history.push({ date: E.today(), label: a.label, from: a.from, to: a.to, reason: a.reason });
    });
  }

  function runReviewNow() {
    var rev = E.runReview(state, getFood, E.today());
    if (rev.metrics.loggedDays < 3) {
      toast('至少记录 3 天再回顾，现在只有 ' + rev.metrics.loggedDays + ' 天');
      return;
    }
    applyAdjustments(rev.adjustments);
    state.review = rev;
    state.lastReview = E.today();
    save();
    render();
    toast(rev.adjustments.length ? '已应用 ' + rev.adjustments.length + ' 项调整' : '本周无需调整');
  }

  function autoReview() {
    if (!state.onboarded) return;
    var last = state.lastReview || state.createdAt.slice(0, 10);
    if (E.daysBetween(last, E.today()) < 7) return;
    var rev = E.runReview(state, getFood, E.today());
    if (rev.metrics.loggedDays < 5) return;
    applyAdjustments(rev.adjustments);
    state.review = rev;
    state.lastReview = E.today();
    save();
    if (rev.adjustments.length) toast('本周自动调整了 ' + rev.adjustments.length + ' 项目标');
  }

  // ── 导入导出 ────────────────────────────────────────────
  function doExport() {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '食纪备份-' + E.today() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast('已导出 JSON 备份');
  }

  function doImport() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var o = JSON.parse(r.result);
          if (!o.profile || !o.goals) throw new Error('格式不对');
          state = E.migrate(o);
          save(); render(); toast('已导入备份');
        } catch (e) { toast('导入失败：文件格式不对'); }
      };
      r.readAsText(f);
    };
    inp.click();
  }

  // ── 安装 ────────────────────────────────────────────────
  function doInstall() {
    if (ui.installEvent) {
      ui.installEvent.prompt();
      ui.installEvent.userChoice.then(function (c) {
        if (c.outcome === 'accepted') toast('已开始安装');
        ui.installEvent = null;
      });
    } else {
      alert('这个浏览器没有直接弹出安装。\n\n安卓 Chrome：右上角 ⋮ →「安装应用」或「添加到主屏幕」。\niPhone Safari：分享按钮 →「添加到主屏幕」。');
    }
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    ui.installEvent = e;
  });
  window.addEventListener('appinstalled', function () { toast('安装完成'); });

  // ── 启动 ────────────────────────────────────────────────
  function init() {
    try {
      autoReview();
      render();
      if (!state.onboarded) openOnboarding();
    } catch (e) {
      if (window.__showErr) window.__showErr('初始化失败：' + (e && e.message));
      else throw e;
    }

    // 启动时若今天还没有体重记录，且距上次 ≥7 天，提示补录
    var last = (state.weighIns || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).pop();
    if (state.onboarded && last && E.daysBetween(last.date, E.today()) >= 7) {
      setTimeout(function () { toast('该称体重了，去「趋势」记录一下'); }, 1200);
    }

    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        reg.addEventListener('updatefound', function () {
          var w = reg.installing;
          if (!w) return;
          w.addEventListener('statechange', function () {
            if (w.state === 'installed' && navigator.serviceWorker.controller) {
              ui.pendingUpdate = true;
              var bar = $('#updatebar');
              if (bar) bar.classList.remove('hidden');
            }
          });
        });
      }).catch(function () { });
      // 有新版本时，不打断她：等页面切到后台再静默切换，回来就是新版
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden' && ui.pendingUpdate) {
          navigator.serviceWorker.getRegistration().then(function (r) {
            if (r && r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
          });
        }
      });
      var btn = $('#btnUpdate');
      if (btn) btn.addEventListener('click', function () {
        navigator.serviceWorker.getRegistration().then(function (r) {
          if (r && r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', function () { location.reload(); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

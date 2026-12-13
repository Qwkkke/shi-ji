/* 核心引擎：纯函数，浏览器与 Node 通用。
   包含：能量计算、目标生成、每日营养汇总、评分、每周自适应调整、数据迁移。 */
(function (global) {
  'use strict';

  // ── 通用小工具 ─────────────────────────────────────────
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dstr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return dstr(new Date()); }
  function parseDay(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parseDay(s); d.setDate(d.getDate() + n); return dstr(d); }
  function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
  function round(n, d) { var m = Math.pow(10, d || 0); return Math.round(n * m) / m; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function sum(arr, f) { return arr.reduce(function (a, x) { return a + f(x); }, 0); }

  // ── 默认配置 ───────────────────────────────────────────
  var DEFAULT_RULES = {
    kcalAdjustStep: 100,      // 每周调整步长
    minKcal: 1200,            // 热量下限
    maxWeeklyLossPct: 1.2,    // 每周最大降幅（%）超过则加餐
    minWeeklyLossPct: 0.3,    // 每周最小降幅（%）低于则减餐
    swellingDaysThreshold: 3, // 一周肿胀天数达到此值 → 降训练量
    backPainDaysThreshold: 3, // 一周腰痛天数达到此值 → 转为核心训练
    backPainLevel: 5,         // 腰痛平均分达到此值 → 转为核心训练
    stepsAdjustPct: 10,       // 步数上限调整幅度（%）
    proteinPerKg: 1.2,        // 每公斤体重蛋白克数
    proteinCap: 110,          // 蛋白上限
    vegGoal: 500,
    oilGoal: 25,
    waterGoal: 1800,
    fiberGoal: 25,
    reviewEveryDays: 7,
    fatPct: 0.27              // 脂肪供能比
  };

  var ACTIVITY = {
    sedentary: { label: '久坐（几乎不运动）', factor: 1.2 },
    light: { label: '轻活动（每周 1–2 次）', factor: 1.3 },
    moderate: { label: '中等（每周 3–4 次）', factor: 1.45 }
  };

  // ── 能量与目标 ─────────────────────────────────────────
  function bmr(p) {
    // Mifflin-St Jeor
    var base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
    return base + (p.sex === 'male' ? 5 : -161);
  }

  function tdee(p) {
    var f = (ACTIVITY[p.activity] || ACTIVITY.light).factor;
    return bmr(p) * f;
  }

  function idealWeight(p) {
    // BMI 22 对应的体重，用于蛋白与目标参考
    var h = p.heightCm / 100;
    return 22 * h * h;
  }

  /**
   * 生成每日目标。
   * 热量：TDEE - 缺口（按每周 0.5–0.8kg 折算），不低于 minKcal。
   * 蛋白：体重 × 1.2，上限 110g；按目标体重收敛，避免高体重时过量。
   */
  function computeGoals(p, rules) {
    var r = Object.assign({}, DEFAULT_RULES, rules || {});
    var base = tdee(p);
    var targetLossKgPerWeek = 0.6;
    var deficit = (targetLossKgPerWeek * 7700) / 7; // ≈660
    deficit = clamp(deficit, 300, 500);             // 不超过 500
    var kcal = Math.round(clamp(base - deficit, r.minKcal, base - 200));
    kcal = Math.round(kcal / 10) * 10;

    var protein = Math.round(clamp(p.weightKg * r.proteinPerKg, 70, r.proteinCap));
    var fat = Math.round((kcal * r.fatPct) / 9);
    var carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
    if (carbs < 60) { carbs = 60; }

    return {
      kcal: kcal,
      protein: protein,
      fat: fat,
      carbs: carbs,
      veg: r.vegGoal,
      oil: r.oilGoal,
      water: r.waterGoal,
      fiber: r.fiberGoal,
      bmr: Math.round(bmr(p)),
      tdee: Math.round(base)
    };
  }

  // ── 每日汇总 ───────────────────────────────────────────
  function entriesOf(log) {
    if (!log || !log.meals) return [];
    var out = [];
    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (m) {
      (log.meals[m] || []).forEach(function (e) { out.push({ meal: m, entry: e }); });
    });
    return out;
  }

  /**
   * 汇总一天。getFood(id) → 食物对象（含每 100g 营养）。
   * 返回 { kcal, p, c, f, fiber, veg, oil, count, unparsed }
   */
  function dayTotals(log, getFood) {
    var t = { kcal: 0, p: 0, c: 0, f: 0, fiber: 0, veg: 0, oil: 0, count: 0, unparsed: 0 };
    entriesOf(log).forEach(function (x) {
      var food = getFood(x.entry.id);
      if (!food) { t.unparsed++; return; }
      var k = (x.entry.g || 0) / 100;
      t.kcal += food.kcal * k;
      t.p += food.p * k;
      t.c += food.c * k;
      t.f += food.f * k;
      t.fiber += (food.fiber || 0) * k;
      if (food.cat === '蔬菜') t.veg += x.entry.g || 0;
      if (food.cat === '油脂') t.oil += x.entry.g || 0;
      t.count++;
    });
    ['kcal', 'p', 'c', 'f', 'fiber', 'veg', 'oil'].forEach(function (k) { t[k] = round(t[k], 1); });
    return t;
  }

  // ── 评分 ───────────────────────────────────────────────
  function statusOf(ratio) {
    if (ratio >= 0.9) return 'good';
    if (ratio >= 0.6) return 'warn';
    return 'bad';
  }

  /**
   * 每日 0–100 评分。返回 { score, parts:[{key,label,value,goal,unit,ratio,status,pts,max}] }
   */
  function scoreDay(totals, goals, log) {
    var parts = [];
    function add(key, label, value, goal, unit, pts, max, status) {
      parts.push({
        key: key, label: label, value: round(value, 0), goal: goal, unit: unit,
        ratio: goal > 0 ? value / goal : 0, status: status, pts: Math.max(0, Math.round(pts)), max: max
      });
    }

    // 蛋白 30 分
    var pr = goals.protein > 0 ? totals.p / goals.protein : 0;
    add('protein', '蛋白质', totals.p, goals.protein, 'g', Math.min(1, pr) * 30, 30, statusOf(pr));

    // 热量 25 分：区间内满分，超了重罚，差太多也扣
    var kr = goals.kcal > 0 ? totals.kcal / goals.kcal : 0;
    var kPts, kStatus;
    if (kr === 0) { kPts = 0; kStatus = 'bad'; }
    else if (kr > 1.0) { kPts = 25 * Math.max(0, 1 - (kr - 1) * 2.5); kStatus = kr <= 1.08 ? 'warn' : 'bad'; }
    else if (kr >= 0.85) { kPts = 25; kStatus = 'good'; }
    else { kPts = 25 * (kr / 0.85); kStatus = kr >= 0.6 ? 'warn' : 'bad'; }
    add('kcal', '热量', totals.kcal, goals.kcal, 'kcal', kPts, 25, kStatus);

    // 蔬菜 15 分
    var vr = goals.veg > 0 ? totals.veg / goals.veg : 0;
    add('veg', '蔬菜', totals.veg, goals.veg, 'g', Math.min(1, vr) * 15, 15, statusOf(vr));

    // 膳食纤维 10 分
    var fr = goals.fiber > 0 ? totals.fiber / goals.fiber : 0;
    add('fiber', '膳食纤维', totals.fiber, goals.fiber, 'g', Math.min(1, fr) * 10, 10, statusOf(fr));

    // 油 10 分：没记录按中性
    var or = goals.oil > 0 ? totals.oil / goals.oil : 0;
    var oPts, oStatus;
    if (totals.oil === 0) { oPts = 8; oStatus = 'neutral'; }
    else if (or <= 1) { oPts = 10; oStatus = 'good'; }
    else { oPts = Math.max(0, 10 - (totals.oil - goals.oil) * 0.25); oStatus = or <= 1.4 ? 'warn' : 'bad'; }
    add('oil', '烹调油', totals.oil, goals.oil, 'g', oPts, 10, oStatus);

    // 饮水 5 分
    var wr = (log && log.water ? log.water : 0) / goals.water;
    add('water', '饮水', (log && log.water) || 0, goals.water, 'ml', Math.min(1, wr) * 5, 5, statusOf(wr));

    // 记录完整度 5 分
    var meals = log && log.meals ? log.meals : {};
    var logged = ['breakfast', 'lunch', 'dinner'].filter(function (m) { return (meals[m] || []).length > 0; }).length;
    add('record', '记录完整', logged, 3, '餐', (logged / 3) * 5, 5, logged >= 3 ? 'good' : logged >= 2 ? 'warn' : 'bad');

    var score = parts.reduce(function (a, x) { return a + x.pts; }, 0);
    return { score: clamp(Math.round(score), 0, 100), parts: parts };
  }

  function grade(score) {
    if (score >= 85) return { text: '很好', cls: 'good' };
    if (score >= 70) return { text: '不错', cls: 'good' };
    if (score >= 55) return { text: '及格', cls: 'warn' };
    return { text: '需改进', cls: 'bad' };
  }

  // ── 每周自适应回顾 ─────────────────────────────────────
  /**
   * 基于最近 7 天数据自动调整目标。
   * state: 完整状态；getFood: 食物解析器。
   * 返回 { metrics, adjustments:[{field,label,from,to,reason}], suggestions:[string] }
   */
  function runReview(state, getFood, refDate) {
    var rules = Object.assign({}, DEFAULT_RULES, state.rules || {});
    var end = refDate || today();
    var start = addDays(end, -6);
    var days = [];
    for (var i = 0; i < 7; i++) days.push(addDays(start, i));

    var kcalList = [], proteinHits = 0, logged = 0, swellDays = 0, stepList = [], painList = [];
    var backPainList = [], laborDays = 0;
    days.forEach(function (d) {
      var log = state.logs[d];
      if (!log) return;
      var t = dayTotals(log, getFood);
      if (t.kcal > 0) {
        logged++;
        kcalList.push(t.kcal);
        if (t.p >= state.goals.protein * 0.9) proteinHits++;
      }
      if (log.swollen) swellDays++;
      if (log.steps > 0) stepList.push(log.steps);
      if (typeof log.pain === 'number' && log.pain > 0) painList.push(log.pain);
      if (typeof log.backPain === 'number' && log.backPain > 0) backPainList.push(log.backPain);
      if (log.labor) laborDays++;
    });

    var avgKcal = kcalList.length ? Math.round(sum(kcalList, function (x) { return x; }) / kcalList.length) : 0;
    var avgSteps = stepList.length ? Math.round(sum(stepList, function (x) { return x; }) / stepList.length) : 0;
    var avgPain = painList.length ? round(sum(painList, function (x) { return x; }) / painList.length, 1) : 0;
    var backPainDays = backPainList.length;
    var avgBackPain = backPainDays ? round(sum(backPainList, function (x) { return x; }) / backPainDays, 1) : 0;

    // 体重趋势：取 14 天内最早与最新两次
    var ws = (state.weighIns || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var recent = ws.filter(function (w) { return daysBetween(w.date, end) <= 14 && daysBetween(w.date, end) >= 0; });
    var slope = 0;
    if (recent.length >= 2) {
      var a = recent[0], b = recent[recent.length - 1];
      var gap = Math.max(1, daysBetween(a.date, b.date));
      slope = ((b.kg - a.kg) / gap) * 7; // kg / 周
    }

    var adjustments = [];
    function adj(field, label, from, to, reason) {
      adjustments.push({ field: field, label: label, from: from, to: to, reason: reason });
    }

    // 1) 热量调整
    if (logged >= 5 && recent.length >= 2) {
      var lossPct = state.profile.weightKg > 0 ? (Math.abs(slope) / state.profile.weightKg) * 100 : 0;
      if (slope > -0.1) {
        var nk1 = Math.max(rules.minKcal, state.goals.kcal - rules.kcalAdjustStep);
        if (nk1 !== state.goals.kcal) adj('kcal', '每日热量', state.goals.kcal, nk1, '近一周体重几乎没动，且记录达标 ≥5 天，热量下调 ' + rules.kcalAdjustStep + ' kcal');
      } else if (lossPct > rules.maxWeeklyLossPct) {
        var nk2 = state.goals.kcal + rules.kcalAdjustStep;
        adj('kcal', '每日热量', state.goals.kcal, nk2, '减重速度快于每周 ' + rules.maxWeeklyLossPct + '%，为防止掉肌肉，热量上调 ' + rules.kcalAdjustStep + ' kcal');
      }
    }

    // 2) 蛋白补足
    if (logged >= 4 && proteinHits <= 2) {
      var np = Math.min(rules.proteinCap, state.goals.protein + 5);
      if (np !== state.goals.protein) adj('protein', '蛋白质目标', state.goals.protein, np, '一周内蛋白达标不足 3 天，目标小幅上调并优先保证每餐一掌蛋白');
    }

    // 3) 膝盖保护：肿胀 → 降量
    if (swellDays >= rules.swellingDaysThreshold) {
      var cap = Math.round(state.walk.capSteps * (1 - rules.stepsAdjustPct / 100) / 100) * 100;
      adj('capSteps', '每日步数上限', state.walk.capSteps, cap, '本周有 ' + swellDays + ' 天出现肿胀，按 10% 经验规则下调步数上限');
    } else if (swellDays === 0 && avgPain <= 3 && state.walk.capSteps < state.walk.triggerSteps * 0.85) {
      var cap2 = Math.round(state.walk.capSteps * (1 + rules.stepsAdjustPct / 100) / 100) * 100;
      adj('capSteps', '每日步数上限', state.walk.capSteps, cap2, '连续 7 天无肿胀、平均疼痛 ≤3 分，步数上限按 10% 经验规则上调');
    }

    // 5) 腰部保护：腰痛天数多 → 切核心训练模式
    var mode = state.trainingMode || '常规';
    if (backPainDays >= rules.backPainDaysThreshold && avgBackPain >= rules.backPainLevel) {
      if (mode !== '仅核心') {
        adj('trainingMode', '训练模式', mode, '仅核心',
          '近一周有 ' + backPainDays + ' 天腰痛（平均 ' + avgBackPain + ' 分），暂停下肢负重与弯腰类训练，只做核心等长 + 平地散步');
      }
    } else if (mode === '仅核心' && backPainDays <= 1 && avgBackPain <= 3 && swellDays === 0) {
      adj('trainingMode', '训练模式', '仅核心', '常规',
        '腰痛已连续一周基本消失且膝盖无肿胀，可以恢复常规训练，负重仍需谨慎加');
    }

    // 6) 文字建议
    var sug = [];
    if (logged < 5) sug.push('本周只记录了 ' + logged + ' 天，先把记录做满 5 天，自适应调整才有依据。');
    if (avgKcal && avgKcal > state.goals.kcal * 1.1) sug.push('平均热量 ' + avgKcal + ' kcal，高于目标 ' + state.goals.kcal + '，优先减烹调油和主食。');
    if (avgKcal && avgKcal < state.goals.kcal * 0.8) sug.push('平均热量偏低，容易掉肌肉，别低于 ' + rules.minKcal + ' kcal。');
    if (proteinHits <= 2 && logged >= 4) sug.push('蛋白达标天数偏少，早餐加 1 个鸡蛋或一杯无糖酸奶最省事。');
    if (swellDays >= 1) sug.push('本周有 ' + swellDays + ' 天膝盖肿胀，走路改成分段短时，训练只做躺/坐动作。');
    if (avgSteps > state.walk.capSteps) sug.push('平均步数 ' + avgSteps + ' 超出上限 ' + state.walk.capSteps + '，这是反复发炎的主要原因。');
    if (backPainDays >= 2) sug.push('本周有 ' + backPainDays + ' 天腰痛，体力活当天不要叠加训练；弯腰搬东西改成屈髋屈膝、物体贴身、不转身。');
    if (laborDays >= 4) sug.push('本周有 ' + laborDays + ' 天干体力活，那几天本身就算训练量，不要再加练下肢。');
    if (!sug.length) sug.push('本周执行得不错，保持当前目标，下周继续观察体重和膝盖反应。');

    return {
      date: end,
      range: [start, end],
      metrics: {
        loggedDays: logged, avgKcal: avgKcal, avgSteps: avgSteps, avgPain: avgPain,
        swellDays: swellDays, slope: round(slope, 2), proteinHits: proteinHits,
        avgBackPain: avgBackPain, backPainDays: backPainDays, laborDays: laborDays
      },
      adjustments: adjustments,
      suggestions: sug
    };
  }

  // ── 自动校准：用真实数据检验「假设的病情」是否还成立 ─────────
  /**
   * 如果她的实际表现和设定的病情不符（比如说是半月板损伤，
   * 但 28 天一次都没肿过、步数天天顶格也不疼），说明当初的
   * 假设可能偏保守或偏严重，这里给出修正建议。
   */
  function reconcile(state, getFood, refDate) {
    var end = refDate || today();
    var days = [];
    for (var i = 0; i < 28; i++) days.push(addDays(end, -i));

    var logged = 0, swellDays = 0, painSum = 0, painN = 0, stepSum = 0, stepN = 0, backSum = 0, backN = 0;
    days.forEach(function (d) {
      var log = state.logs[d];
      if (!log) return;
      var t = dayTotals(log, getFood);
      if (t.kcal > 0) logged++;
      if (log.swollen) swellDays++;
      if (typeof log.pain === 'number' && log.pain > 0) { painSum += log.pain; painN++; }
      if (typeof log.backPain === 'number' && log.backPain > 0) { backSum += log.backPain; backN++; }
      if (log.steps > 0) { stepSum += log.steps; stepN++; }
    });

    var avgPain = painN ? round(painSum / painN, 1) : 0;
    var avgBack = backN ? round(backSum / backN, 1) : 0;
    var avgSteps = stepN ? Math.round(stepSum / stepN) : 0;
    var items = [];

    if (logged < 10) {
      return {
        items: [{ level: 'info', text: '记录满 10 天后才能做病情校准，现在只有 ' + logged + ' 天。' }],
        metrics: { loggedDays: logged }
      };
    }

    // 1) 假设偏保守：从不肿、不太痛，步数却经常顶到上限
    if (swellDays === 0 && avgPain <= 2 && stepN >= 8 && avgSteps >= state.walk.capSteps * 0.9) {
      var newCap = Math.round(state.walk.capSteps * 1.15 / 100) * 100;
      items.push({
        level: 'up',
        text: '近 28 天 0 次肿胀、平均膝痛 ' + avgPain + ' 分，步数还经常顶到 ' + state.walk.capSteps +
          ' 的上限。说明膝盖耐受比当初估计的高，可以把上限提到 ' + newCap + ' 步（一次加 15%）。',
        auto: { field: 'capSteps', to: newCap }
      });
    }

    // 2) 假设偏乐观：很低的量也反复肿 / 痛
    if (swellDays >= 6 && stepN >= 8 && avgSteps <= state.walk.capSteps * 0.6) {
      items.push({
        level: 'down',
        text: '近 28 天有 ' + swellDays + ' 天肿胀，而平均步数只有 ' + avgSteps + '（上限的 ' +
          Math.round((avgSteps / state.walk.capSteps) * 100) + '%）。走这么少还反复肿，可能不只是「走多了」这一个原因，' +
          '建议复诊时把这份记录给医生看，确认诊断和关节内情况。'
      });
    }

    // 3) 腰痛表现和设定的腰突不符
    var lumbar = (state.profile && state.profile.lumbar) || 'both';
    if (lumbar !== 'none' && backN >= 8 && avgBack <= 1 && swellDays === 0) {
      items.push({
        level: 'info',
        text: '近 28 天腰痛平均只有 ' + avgBack + ' 分。如果医生已经确认好转，可以在「我的 → 诊断与医嘱」里把腰部限制放宽；' +
          '如果只是没记录，建议每天顺手记一下。'
      });
    }

    // 4) 热量已到下限但体重长期不动
    var ws = (state.weighIns || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (ws.length >= 2) {
      var a = ws[0], b = ws[ws.length - 1];
      var gap = Math.max(1, daysBetween(a.date, b.date));
      var slope = ((b.kg - a.kg) / gap) * 7;
      if (gap >= 21 && slope > -0.1 && state.goals.kcal <= (state.rules.minKcal || 1200) + 50) {
        items.push({
          level: 'info',
          text: '热量已经压到下限，体重连续 ' + Math.round(gap / 7) + ' 周没动。这时候再减饭会掉肌肉，' +
            '正确做法是加活动量（散步、卧式单车），而不是继续少吃。'
        });
      }
    }

    if (!items.length) {
      items.push({ level: 'ok', text: '近 28 天的数据和设定的病情吻合，不需要校准。' });
    }

    return {
      items: items,
      metrics: {
        loggedDays: logged, swellDays: swellDays, avgPain: avgPain,
        avgBack: avgBack, avgSteps: avgSteps, days: 28
      }
    };
  }

  // ── 数据迁移 ───────────────────────────────────────────
  var SCHEMA = 2;

  function defaultState(profile) {
    var p = Object.assign({
      name: '', sex: 'female', age: 35, heightCm: 165, weightKg: 65,
      targetWeightKg: 60, activity: 'light', knee: 'none', hasLocking: false,
      lumbar: 'none', labor: false
    }, profile || {});
    var rules = Object.assign({}, DEFAULT_RULES);
    var goals = computeGoals(p, rules);
    return {
      schema: SCHEMA,
      createdAt: new Date().toISOString(),
      profile: p,
      goals: goals,
      autoGoals: true,
      walk: { triggerSteps: 6000, capSteps: 4000 },
      trainingMode: '常规',
      rotation: { idx: 0, sessions: [] },
      medical: {
        kneeGrade: '', lumbarLevel: '', forbidden: [], recommended: [], note: '', nextVisit: ''
      },
      rules: rules,
      logs: {},
      weighIns: [{ date: today(), kg: p.weightKg, waist: 0 }],
      favorites: [],
      customFoods: [],
      recipes: [],
      history: [],
      lastReview: ''
    };
  }

  var MIGRATIONS = {
    // 1 → 2：补上 walk / rules / schema 字段
    1: function (s) {
      s.walk = s.walk || { triggerSteps: 6000, capSteps: 4000 };
      s.rules = Object.assign({}, DEFAULT_RULES, s.rules || {});
      s.schema = 2;
      return s;
    }
  };

  function migrate(state) {
    var s = state || {};
    var v = s.schema || 1;
    while (v < SCHEMA && MIGRATIONS[v]) {
      s = MIGRATIONS[v](s);
      v = s.schema;
    }
    if (!s.schema) s.schema = SCHEMA;
    return s;
  }

  var Engine = {
    DEFAULT_RULES: DEFAULT_RULES,
    ACTIVITY: ACTIVITY,
    SCHEMA: SCHEMA,
    pad: pad, dstr: dstr, today: today, parseDay: parseDay, addDays: addDays,
    daysBetween: daysBetween, round: round, clamp: clamp,
    bmr: bmr, tdee: tdee, idealWeight: idealWeight,
    computeGoals: computeGoals, dayTotals: dayTotals, scoreDay: scoreDay, grade: grade,
    entriesOf: entriesOf, runReview: runReview, reconcile: reconcile,
    defaultState: defaultState, migrate: migrate
  };

  global.Engine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);

/* 离线教练：读当前数据，回答高频问题。纯函数，可在 Node 里测试。
   设计原则：每个回答都必须引用她当天的真实数字，不能是通用鸡汤。 */
(function (g) {
  'use strict';

  function num(n) { return Math.round(n).toLocaleString('zh-CN'); }
  function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) : 0; }

  // 补蛋白的具体组合（按缺口大小给）
  function proteinFix(gap) {
    if (gap <= 0) return '蛋白已经够了，不用再补。';
    if (gap <= 8) return '差 ' + Math.round(gap) + 'g：一杯无糖酸奶（150g，约 5g）+ 1 个鸡蛋（7g）就够了。';
    if (gap <= 18) return '差 ' + Math.round(gap) + 'g：加一份鸡胸 100g（22g），或者北豆腐 150g（12g）+ 1 个鸡蛋。';
    if (gap <= 30) return '差 ' + Math.round(gap) + 'g：晚饭吃一份鱼或鸡胸 120g（约 24g），再来一杯牛奶（8g）。';
    return '差 ' + Math.round(gap) + 'g，缺口偏大：晚餐主菜换成 150g 鱼/鸡胸 + 一杯无糖酸奶，别靠蛋白粉凑。';
  }

  function vegFix(gap) {
    if (gap <= 0) return '蔬菜够了。';
    if (gap <= 150) return '差 ' + Math.round(gap) + 'g：一小盘清炒绿叶菜（约 150g）就补上。';
    return '差 ' + Math.round(gap) + 'g：晚饭一大盘（250–300g）绿叶菜 + 一份菌菇，尽量水煮或蒜蓉，少放油。';
  }

  function kneeAdvice(log, walk) {
    var p = log.pain || 0;
    if (log.swollen) {
      return '今天有肿胀，按规则处理：① 明天步数减半（目标 ≤' + num(Math.round(walk.capSteps / 2)) + ' 步）；' +
        '② 训练只做躺/坐的等长收缩和直腿抬高；③ 冰敷 10–15 分钟，每天 2 次；④ 抬高腿 15 分钟。' +
        '如果 3–5 天不消，去医院复查。';
    }
    if (p >= 6) return '疼痛 ' + p + ' 分偏高：明天暂停走路和所有负重动作，只做股四头肌等长收缩（0°/30°/60° 各一组）。连续 2 天不降就看医生。';
    if (p >= 4) return '疼痛 ' + p + ' 分，处于黄区：走路控制在 ' + num(Math.round(walk.capSteps * 0.8)) + ' 步以内，训练只做 A 档（躺/坐动作），不做静蹲。';
    if (p > 0) return '疼痛 ' + p + ' 分，在安全区（≤3）。可以按计划练，但记住：练完第二天不加重才算合格。';
    return '今天没记疼痛。如果完全无痛，可以按计划练；练完第二天不肿不痛，下周才允许加量。';
  }

  function backAdvice(log, mode) {
    var bp = log.backPain || 0;
    var base = '';
    if (bp >= 6) base = '腰痛 ' + bp + ' 分：今天别练负重、别弯腰搬东西，只做鸟狗 + 死虫 + 侧桥（麦吉尔体系），加平地散步。';
    else if (bp >= 4) base = '腰痛 ' + bp + ' 分：训练降为核心三件套，深蹲、硬拉、俯身划船全部停掉。';
    else if (bp > 0) base = '腰痛 ' + bp + ' 分，在可控范围：可以练，但所有动作保持腰椎中立，别塌腰。';
    else base = '今天没记腰痛。腰突的底线是：不弯腰负重、不扭转、不负重久坐。';
    if (mode === '仅核心') base += ' 当前系统已切到「仅核心」模式。';
    if (log.labor) base += ' 今天干了体力活，训练就免了。';
    return base;
  }

  function canAddLoad(ctx) {
    var r = ctx.review;
    if (!r) return '还没有周报数据。先记满 5 天，系统才能判断能不能加量。';
    var m = r.metrics;
    var okKnee = m.swellDays === 0 && m.avgPain <= 3;
    var okBack = m.backPainDays <= 1 && m.avgBackPain <= 3;
    if (okKnee && okBack) {
      return '可以小步加量。本周 ' + m.swellDays + ' 天肿胀、平均膝痛 ' + m.avgPain + ' 分、' +
        m.backPainDays + ' 天腰痛，都达标。按 10% 经验规则（非指南）：步数上限从 ' + num(ctx.walk.capSteps) +
        ' 提到 ' + num(Math.round(ctx.walk.capSteps * 1.1 / 100) * 100) + ' 步，只加时长不加速度。';
    }
    var why = [];
    if (m.swellDays > 0) why.push(m.swellDays + ' 天肿胀');
    if (m.avgPain > 3) why.push('膝痛平均 ' + m.avgPain + ' 分');
    if (m.backPainDays > 1) why.push(m.backPainDays + ' 天腰痛');
    return '还不能加量（' + why.join('、') + '）。先维持当前步数上限 ' + num(ctx.walk.capSteps) + ' 步，' +
      '等连续 7 天不肿、疼痛 ≤3 分再说。';
  }

  function dinnerIdea(ctx) {
    var g = ctx.goals, t = ctx.totals;
    var kcalLeft = Math.round(g.kcal - t.kcal);
    var pLeft = Math.round(g.protein - t.p);
    if (kcalLeft < 200) return '今天热量只剩 ' + kcalLeft + ' kcal 了，晚饭就吃点清淡的：一大盘蔬菜 + 一份豆腐或虾，主食减半，别再加油。';
    var s = '今天还剩 ' + kcalLeft + ' kcal、蛋白差 ' + Math.max(0, pLeft) + 'g。推荐这一套：\n';
    s += '· 主菜：清蒸鱼 120g 或鸡胸 100g（约 22–24g 蛋白）\n';
    s += '· 配菜：绿叶菜 250g + 菌菇，油控制在 1 瓷勺\n';
    s += '· 主食：红薯 150g 或杂粮饭半碗\n';
    s += '· 如果蛋白还差，加一杯无糖酸奶';
    return s;
  }

  var FORBID_LABEL = {
    deepFlexion: '深蹲/深屈膝', impact: '跑跳冲击', spinalLoad: '弯腰负重',
    extension: '腰椎过伸', twist: '扭转躯干', stairs: '爬楼爬山',
    kneel: '跪姿', standing: '长时间站立'
  };
  var REC_LABEL = {
    aqua: '游泳/水中运动', bike: '骑车', walk: '平地散步',
    core: '核心训练', strength: '轻力量训练'
  };

  function doctorAdvice(c) {
    var m = c.medical || {};
    var dx = [];
    if (m.kneeGrade) dx.push('膝 ' + m.kneeGrade);
    if (m.lumbarLevel) dx.push('腰 ' + m.lumbarLevel);
    var s = dx.length ? '医生诊断：' + dx.join('；') + '。' : '还没录入诊断。';
    if ((m.forbidden || []).length) {
      s += '明确禁止：' + m.forbidden.map(function (k) { return FORBID_LABEL[k] || k; }).join('、') + '，这些动作已从训练计划中剔除。';
    }
    if ((m.recommended || []).length) {
      s += '建议做：' + m.recommended.map(function (k) { return REC_LABEL[k] || k; }).join('、') + '。';
    }
    if (m.note) s += '备注：' + m.note + '。';
    if (m.nextVisit) s += '下次复诊：' + m.nextVisit + '。';
    if (!dx.length && !(m.forbidden || []).length) {
      s += '还没有录入医嘱。在「我的 → 诊断与医嘱」填上医生的话，训练计划就会自动避开禁忌动作。';
    }
    return s;
  }

  var INTENTS = [
    {
      id: 'kcal', keys: ['热量', '卡路里', '大卡', '吃多', '超标', '还差多少'],
      run: function (c) {
        var t = c.totals, g = c.goals, d = t.kcal - g.kcal;
        if (t.kcal === 0) return '她今天还没记录。在「今日 → 早餐 + 添加」补一顿，10 秒就够。';
        if (d > 0) return '今天已经吃了 ' + num(t.kcal) + ' kcal，超目标 ' + num(d) + ' kcal。下一餐减主食、菜过水、别喝汤。明天回到 ' + num(g.kcal) + ' 就行，不用饿一顿补。';
        return '今天吃了 ' + num(t.kcal) + ' kcal，目标 ' + num(g.kcal) + '，还剩 ' + num(-d) + ' kcal（完成 ' + pct(t.kcal, g.kcal) + '%）。' + (d > -200 ? '基本到位了。' : '晚饭可以正常吃。');
      }
    },
    {
      id: 'protein', keys: ['蛋白', '蛋白质', '肌肉'],
      run: function (c) {
        var gap = c.goals.protein - c.totals.p;
        return '今天蛋白 ' + Math.round(c.totals.p) + 'g / 目标 ' + c.goals.protein + 'g（' + pct(c.totals.p, c.goals.protein) + '%）。' + proteinFix(gap);
      }
    },
    {
      id: 'veg', keys: ['蔬菜', '青菜', '纤维', '便秘'],
      run: function (c) {
        var gap = c.goals.veg - c.totals.veg;
        return '蔬菜 ' + Math.round(c.totals.veg) + 'g / 目标 ' + c.goals.veg + 'g。' + vegFix(gap);
      }
    },
    {
      id: 'knee', keys: ['膝盖', '半月板', '肿', '关节', '腿疼', '膝'],
      run: function (c) { return kneeAdvice(c.log, c.walk); }
    },
    {
      id: 'back', keys: ['腰', '腰突', '腰间盘', '腰椎', '劳损', '背'],
      run: function (c) { return backAdvice(c.log, c.trainingMode); }
    },
    {
      id: 'steps', keys: ['步数', '走路', '多少步', '散步'],
      run: function (c) {
        var s = c.log.steps || 0;
        if (!s) return '今天还没记步数。她的上限是 ' + num(c.walk.capSteps) + ' 步（发炎阈值 ' + num(c.walk.triggerSteps) + ' 的 65%），拆成 3 次、每次 10–15 分钟走。';
        var over = s - c.walk.capSteps;
        if (over > 0) return '今天 ' + num(s) + ' 步，超上限 ' + num(over) + ' 步。这是膝盖反复发炎最直接的原因，明天回到 ' + num(c.walk.capSteps) + ' 以内。';
        return '今天 ' + num(s) + ' 步，在 ' + num(c.walk.capSteps) + ' 的上限内，很好。注意分次走，别一次走完。';
      }
    },
    {
      id: 'addload', keys: ['加量', '能不能加', '增加', '进阶', '可以多'],
      run: function (c) { return canAddLoad(c); }
    },
    {
      id: 'weight', keys: ['体重', '不掉', '平台', '没瘦', '瘦了', '减重'],
      run: function (c) {
        var w = c.weight || {};
        var s = '当前 ' + (w.now || '—') + ' kg，目标 ' + (w.target || '—') + ' kg';
        if (w.slope !== undefined && w.slope !== 0) s += '，最近每周变化 ' + (w.slope > 0 ? '+' : '') + w.slope + ' kg';
        s += '。';
        if (w.slope !== undefined && w.slope > -0.1) {
          s += '体重没动先别急着减饭：查三件事——① 烹调油是不是超了 25g；② 蛋白够不够 ' + c.goals.protein + 'g；③ 有没有漏记的零食饮料。都排除后，下周热量降 100 kcal。';
        } else if (w.slope < -0.9) {
          s += '掉得偏快，容易掉肌肉，建议每天加 100 kcal（加在主食或牛奶上）。';
        } else {
          s += '速度正好（每周 0.5–0.8kg 最理想），保持就行。';
        }
        return s;
      }
    },
    {
      id: 'train', keys: ['训练', '练什么', '运动', '动作', '今天练'],
      run: function (c) {
        var p = c.planToday;
        if (!p) return '训练页里有她今天该练的那一套。';
        if (!p.ex || !p.ex.length) return '今天是休息日（' + p.title + '）。散步 10–15 分钟就好。';
        return '今天练「' + p.title + '」，约 ' + (p.min || 0) + ' 分钟：' + p.ex.map(function (e) { return e.name; }).join('、') + '。具体组数和视频在「训练」页。';
      }
    },
    {
      id: 'eat', keys: ['吃什么', '晚饭', '晚饭吃', '推荐', '食谱', '怎么吃'],
      run: function (c) { return dinnerIdea(c); }
    },
    {
      id: 'water', keys: ['水', '喝水', '饮水'],
      run: function (c) {
        var w = c.log.water || 0;
        return '今天喝了 ' + num(w) + ' ml / 目标 ' + num(c.goals.water) + ' ml。' + (w >= c.goals.water ? '够了。' : '还差 ' + num(c.goals.water - w) + ' ml，约 ' + Math.ceil((c.goals.water - w) / 250) + ' 杯。');
      }
    },
    {
      id: 'labor', keys: ['体力活', '干活', '上班', '累'],
      run: function (c) {
        if (c.log.labor) return '今天干了体力活，那本身就等于一次大负荷训练：不要再加练下肢，把蛋白吃到 ' + c.goals.protein + 'g，晚上早点睡。';
        return '干体力活那天算一次训练，别再叠加。搬东西时屈髋屈膝、物体贴身、不转身，这是护腰的三条底线。';
      }
    },
    {
      id: 'doctor', keys: ['医生', '医嘱', '大夫', '诊断', '医院', '复诊'],
      run: function (c) { return doctorAdvice(c); }
    },
    {
      id: 'why', keys: ['为什么', '原理', '规则', '怎么算'],
      run: function (c) {
        return '这套规则的核心是「负荷预算」：膝盖和腰的承受力有限，走路、干活、训练都在花同一个预算。' +
          '所以系统先看肿胀和疼痛，再决定给多少步数、能不能加练，最后才谈热量。' +
          '热量目标 = 基础代谢 ' + num(c.goals.bmr || 0) + ' × 活动系数 − 缺口，蛋白按体重 1.2g/kg。';
      }
    },
    {
      id: 'help', keys: ['帮助', '能问', '你会', '怎么用'],
      run: function () {
        return '可以问我：今天还差什么（蛋白/蔬菜/热量）、膝盖肿了怎么办、腰疼能不能练、明天能不能加量、体重为什么不降、晚饭吃什么、今天练什么。所有回答都基于她当天的真实记录。';
      }
    }
  ];

  function match(text, list) {
    var hit = null, best = 0;
    list.forEach(function (it) {
      var score = 0;
      it.keys.forEach(function (k) { if (text.indexOf(k) >= 0) score += k.length; });
      if (score > best) { best = score; hit = it; }
    });
    return hit;
  }

  function answer(q, ctx) {
    var text = String(q || '').trim();
    if (!text) return { text: '你想问什么？可以点下面的快捷问题。', intent: null };

    // 先匹配具体主题，再匹配「为什么/原理」这类泛问题，避免“体重为什么不动”被泛问题抢走
    var topics = INTENTS.filter(function (it) { return it.id !== 'why'; });
    var hit = match(text, topics) || match(text, INTENTS);

    if (!hit) {
      return {
        text: '这个问题我暂时答不了。可以试试：今天还差什么 / 膝盖肿了怎么办 / 明天能不能加量 / 晚饭吃什么。',
        intent: null
      };
    }
    try {
      return { text: hit.run(ctx), intent: hit.id };
    } catch (e) {
      return { text: '计算时出错了：' + e.message, intent: hit.id };
    }
  }

  var QUICK = [
    '今天还差什么？',
    '膝盖肿了怎么办？',
    '明天能不能加量？',
    '腰疼还能练吗？',
    '体重为什么不降？',
    '晚饭吃什么？'
  ];

  /** 生成可复制/可分享的提问：角色 + 完整上下文 + 硬约束 + 输出格式。 */
  function buildPrompt(q, ctx, scenario) {
    var g = ctx.goals, t = ctx.totals, l = ctx.log;
    var m = ctx.medical || {};
    var wk = ctx.week || {};
    var p = ctx.profile || {};

    var ROLE = {
      diet: '你是一位临床营养师，擅长中式家常饮食的微调，而不是让人换一套吃法。',
      rehab: '你是一位运动康复治疗师，擅长膝关节和腰椎损伤后的渐进式训练安排。',
      auto: '你同时具备运动康复和临床营养两方面的专业背景。'
    };
    var role = ROLE[scenario] || ROLE.auto;

    var L = [];
    L.push('【角色】' + role + '以下是用户的日常自建记录（非医疗检验数据），请据此给出针对性建议。');
    L.push('');

    L.push('【用户背景】');
    var sexText = p.sex === 'male' ? '男性' : p.sex === 'female' ? '女性' : '未填写性别';
    var ageText = p.age != null && p.age !== '' ? p.age + ' 岁' : '年龄未填写';
    var heightText = p.heightCm != null && p.heightCm !== '' ? p.heightCm + ' cm' : '身高未填写';
    L.push(ageText + sexText + '，身高 ' + heightText + '，当前体重 ' +
      (ctx.weight && ctx.weight.now != null ? ctx.weight.now : '—') + ' kg，目标 ' +
      (ctx.weight && ctx.weight.target != null ? ctx.weight.target : '—') + ' kg。');
    var profileNotes = [];
    if (p.knee && p.knee !== 'none') profileNotes.push('已记录膝关节问题');
    if (p.lumbar && p.lumbar !== 'none') profileNotes.push('已记录腰部问题');
    if (p.labor) profileNotes.push('日常可能需要干体力活');
    if (profileNotes.length) L.push('用户档案：' + profileNotes.join('；') + '。');
    if (!m.kneeGrade && !m.lumbarLevel) L.push('具体诊断尚未录入，请不要擅自补全。');
    if (m.kneeGrade) L.push('膝关节诊断补充：' + m.kneeGrade + '。');
    if (m.lumbarLevel) L.push('腰椎诊断补充：' + m.lumbarLevel + '。');
    if ((m.forbidden || []).length) {
      L.push('医生明确禁止（请勿推荐以下任何动作或活动）：' +
        m.forbidden.map(function (k) { return FORBID_LABEL[k] || k; }).join('、') + '。');
    }
    if ((m.recommended || []).length) {
      L.push('医生允许或建议：' + m.recommended.map(function (k) { return REC_LABEL[k] || k; }).join('、') + '。');
    }
    if (m.note) L.push('医嘱备注：' + m.note);
    if (m.nextVisit) L.push('下次复诊：' + m.nextVisit + '。');
    L.push('');

    L.push('【今日饮食】');
    L.push('热量 ' + Math.round(t.kcal) + ' / 目标 ' + g.kcal + ' kcal；蛋白 ' + Math.round(t.p) + ' / ' + g.protein +
      ' g；蔬菜 ' + Math.round(t.veg) + ' / ' + g.veg + ' g；饮水 ' + (l.water || 0) + ' / ' + g.water + ' ml。');
    L.push('');

    L.push('【今日身体】');
    L.push('步数 ' + (l.steps || 0) + '（自设上限 ' + ctx.walk.capSteps + ' 步）；');
    L.push('膝盖疼痛 ' + (l.pain || 0) + '/10，膝盖肿胀：' + (l.swollen ? '有' : '无') + '；');
    L.push('腰部疼痛 ' + (l.backPain || 0) + '/10；今日是否干体力活：' + (l.labor ? '是' : '否') + '；');
    L.push('当前训练模式：' + ctx.trainingMode + '（训练按轮换进行，不按星期排）。');
    if (wk.logged != null) {
      L.push('最近 7 天：记录 ' + wk.logged + ' 天，膝盖肿胀 ' + (wk.swell || 0) + ' 天，完成训练 ' + (wk.sessions || 0) + ' 次。');
    }
    if (ctx.weight && ctx.weight.slope) {
      L.push('体重趋势：近两周约 ' + (ctx.weight.slope > 0 ? '+' : '') + ctx.weight.slope + ' kg/周。');
    }
    L.push('');

    L.push('【我的问题】');
    L.push(q || '今天的热量、训练和膝盖处理该怎么调整？');
    L.push('');

    L.push('【回答要求】');
    L.push('1. 用中文，先给结论，再简要说明原因，最后给具体可执行的步骤（含分量、次数或时间）。');
    L.push('2. 总字数控制在 300 字以内，不要客套话，不要通用免责声明。');
    L.push('3. 严格遵守上面「医生明确禁止」的内容；如果我的问题本身与医嘱冲突，请直接指出。');
    L.push('4. 出现疼痛明显加重、腿部麻木或放射痛、关节交锁卡住时，必须提醒就医。');
    L.push('5. 不要给出药物剂量，不要推荐处方药或减重针剂。');
    L.push('6. 信息不足时直接说明缺什么，不要编造数字。');

    return L.join('\n');
  }

  g.Coach = { answer: answer, QUICK: QUICK, INTENTS: INTENTS, buildPrompt: buildPrompt };
  if (typeof module !== 'undefined' && module.exports) module.exports = g.Coach;
})(typeof window !== 'undefined' ? window : globalThis);

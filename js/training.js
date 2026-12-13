/* 训练反馈：把「做过什么」变成「做得怎么样」。
   纯函数，浏览器与 Node 通用。 */
(function (g) {
  'use strict';

  function daysBetween(a, b) {
    var pa = a.split('-'), pb = b.split('-');
    var da = new Date(+pa[0], +pa[1] - 1, +pa[2]);
    var db = new Date(+pb[0], +pb[1] - 1, +pb[2]);
    return Math.round((db - da) / 86400000);
  }

  function exOf(PLAN, id) {
    return (PLAN && PLAN.EX && PLAN.EX[id]) || null;
  }

  function sessionsOf(PLAN, mode) {
    var S = (PLAN && PLAN.SESSIONS) || {};
    return S[mode] || S['常规'] || [];
  }

  function groupOf(ex) {
    var t = (ex && ex.tags) || [];
    if (t.indexOf('有氧') >= 0) return '有氧';
    if (t.indexOf('臀') >= 0 || t.indexOf('腿') >= 0) return '臀腿';
    if (t.indexOf('核心') >= 0 || t.indexOf('腰') >= 0) return '核心腰腹';
    if (t.indexOf('上肢') >= 0) return '上肢';
    return '其他';
  }

  /**
   * 分析训练记录。
   * @param {object} state 完整状态
   * @param {object} PLAN  plan.js 导出的对象
   * @param {string} today ISO 日期
   */
  function analyze(state, PLAN, today) {
    var mode = (state && state.trainingMode) || '常规';
    var list = sessionsOf(PLAN, mode);
    var byKey = {};
    list.forEach(function (s) { byKey[s.key] = s; });

    var sessions = ((state && state.rotation && state.rotation.sessions) || []).slice()
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });

    var s7 = 0, s28 = 0, lastDate = '', lastKey = '';
    sessions.forEach(function (s) {
      var gap = daysBetween(s.date, today);
      if (gap < 0) return;
      if (gap < 7) s7++;
      if (gap < 28) s28++;
      if (!lastDate || s.date > lastDate) { lastDate = s.date; lastKey = s.key; }
    });
    var gapDays = lastDate ? daysBetween(lastDate, today) : -1;

    // 动作完成度
    var stats = {};
    sessions.forEach(function (s) {
      var plan = byKey[s.key];
      if (!plan) return;
      var log = (state.logs || {})[s.date] || {};
      var done = log.done || [];
      (plan.ex || []).forEach(function (id) {
        if (!stats[id]) stats[id] = { scheduled: 0, done: 0, name: (exOf(PLAN, id) || {}).name || id };
        stats[id].scheduled++;
        if (done.indexOf(id) >= 0) stats[id].done++;
      });
    });

    // 肌群分布（近 28 天）
    var groups = { '臀腿': 0, '核心腰腹': 0, '上肢': 0, '有氧': 0, '其他': 0 };
    var totalDone = 0;
    sessions.forEach(function (s) {
      if (daysBetween(s.date, today) >= 28) return;
      var done = ((state.logs || {})[s.date] || {}).done || [];
      done.forEach(function (id) {
        var ex = exOf(PLAN, id);
        if (!ex) return;
        groups[groupOf(ex)] = (groups[groupOf(ex)] || 0) + 1;
        totalDone++;
      });
    });

    // 训练后反应：训练次日肿胀或膝痛 ≥5
    var badAfter = 0;
    sessions.forEach(function (s) {
      var next = nextDay(s.date);
      var l = (state.logs || {})[next];
      if (!l) return;
      if (l.swollen || (l.pain || 0) >= 5) badAfter++;
    });

    // ── 生成反馈条目 ────────────────────────────────
    var items = [];

    if (sessions.length === 0) {
      items.push({
        level: 'info', title: '还没有训练记录',
        text: '第一次练完点一下「这次练完了，记一笔」，之后这里会告诉你练得够不够、偏没偏。'
      });
      return { items: items, s7: 0, s28: 0, gapDays: -1, stats: stats, groups: groups, totalDone: 0, badAfter: 0 };
    }

    // 1. 频次
    if (s7 >= 3) {
      items.push({ level: 'good', title: '本周 ' + s7 + ' 次', text: '频率够了（推荐每周 2–3 次），注意别连续两天练同一套。' });
    } else if (s7 >= 2) {
      items.push({ level: 'good', title: '本周 ' + s7 + ' 次', text: '正好在推荐区间。保持这个节奏就行。' });
    } else if (s7 === 1) {
      items.push({ level: 'info', title: '本周 1 次', text: '略少但没关系，有空再补一次就回到正常节奏。' });
    } else {
      items.push({
        level: 'warn', title: '本周还没练',
        text: gapDays >= 0 ? ('距上次训练已经 ' + gapDays + ' 天。先做一次最短的核心三件套，比等「有空再好好练」更有效。') : '先完成一次训练吧。'
      });
    }

    // 2. 腿部占比（医生的判断：腿部肌肉偏少）
    if (totalDone >= 6) {
      var legPct = Math.round((groups['臀腿'] / totalDone) * 100);
      if (legPct < 40) {
        items.push({
          level: 'warn', title: '臀腿只占 ' + legPct + '%',
          text: '近 28 天完成 ' + totalDone + ' 个动作，其中臀腿 ' + groups['臀腿'] + ' 个。医生说腿部肌肉偏少，建议让臀腿占到一半以上——优先做普拉提 A 和 C。'
        });
      } else {
        items.push({
          level: 'good', title: '臀腿占 ' + legPct + '%',
          text: '近 28 天 ' + totalDone + ' 个动作里臀腿 ' + groups['臀腿'] + ' 个，方向是对的。'
        });
      }
    }

    // 3. 总被跳过的动作
    var skipped = Object.keys(stats).filter(function (id) {
      return stats[id].scheduled >= 2 && stats[id].done === 0;
    });
    if (skipped.length) {
      items.push({
        level: 'warn', title: '一直没做的动作',
        text: skipped.slice(0, 3).map(function (id) {
          return '「' + stats[id].name + '」安排了 ' + stats[id].scheduled + ' 次，一次没勾';
        }).join('；') + '。如果是因为疼或做不来，告诉我是哪个，我把它换掉。'
      });
    }

    // 4. 最近一次的完成度
    var last = sessions[sessions.length - 1];
    var lastPlan = byKey[last.key];
    if (lastPlan) {
      var lastDone = (((state.logs || {})[last.date] || {}).done || []);
      var hit = (lastPlan.ex || []).filter(function (id) { return lastDone.indexOf(id) >= 0; }).length;
      var total = (lastPlan.ex || []).length;
      if (total > 0) {
        var ratio = Math.round((hit / total) * 100);
        items.push({
          level: ratio >= 80 ? 'good' : ratio >= 50 ? 'info' : 'warn',
          title: '上次完成 ' + hit + '/' + total + '（' + ratio + '%）',
          text: last.date.slice(5) + ' 的「' + lastPlan.title + '」' + (ratio >= 80 ? '，完成度不错。' : '，下次可以从缺的那几个开始。')
        });
      }
    }

    // 5. 训练后反应
    if (badAfter > 0) {
      items.push({
        level: 'warn', title: '有 ' + badAfter + ' 次训练后不适',
        text: '训练次日出现肿胀或膝痛 ≥5 分。先减量：动作组数减半，靠墙静蹲这类负重动作先停，观察两周。'
      });
    } else if (sessions.length >= 3) {
      items.push({ level: 'good', title: '训练后没有不适记录', text: '练完的第二天都没有肿胀或明显疼痛，说明当前负荷在她能承受的范围内。' });
    }

    // 6. 间隔
    if (gapDays >= 10) {
      items.push({ level: 'info', title: '距上次 ' + gapDays + ' 天', text: '不催，回来接着上次那个往下练就行，不用从头开始。' });
    }

    return {
      items: items.slice(0, 5),
      s7: s7, s28: s28, gapDays: gapDays, stats: stats,
      groups: groups, totalDone: totalDone, badAfter: badAfter
    };
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function nextDay(s) {
    var p = s.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    d.setDate(d.getDate() + 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /** 一次训练结束后的即时小结 */
  function sessionSummary(state, session, PLAN) {
    if (!session) return null;
    var log = (state.logs || {})[session.date] || {};
    var done = log.done || [];
    var ex = (session.ex || []).map(function (id) { return exOf(PLAN, id); }).filter(Boolean);
    var hit = (session.ex || []).filter(function (id) { return done.indexOf(id) >= 0; });
    var groups = {};
    hit.forEach(function (id) {
      var g = groupOf(exOf(PLAN, id));
      groups[g] = (groups[g] || 0) + 1;
    });
    var groupText = Object.keys(groups).map(function (k) { return k + ' ' + groups[k] + ' 个'; }).join(' · ');
    return {
      title: session.title,
      done: hit.length,
      total: (session.ex || []).length,
      minutes: session.min || 0,
      groups: groupText,
      ratio: session.ex && session.ex.length ? Math.round((hit.length / session.ex.length) * 100) : 0,
      pain: log.pain || 0,
      backPain: log.backPain || 0,
      swollen: !!log.swollen
    };
  }

  var Training = { analyze: analyze, sessionSummary: sessionSummary, groupOf: groupOf, daysBetween: daysBetween };
  g.Training = Training;
  if (typeof module !== 'undefined' && module.exports) module.exports = Training;
})(typeof window !== 'undefined' ? window : globalThis);

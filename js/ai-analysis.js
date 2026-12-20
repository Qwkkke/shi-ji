/* 食纪 · DeepSeek 今日饮食分析：只负责组装提示词和解析 OpenAI 兼容响应。 */
(function (root) {
  'use strict';

  var ENDPOINT = 'https://api.deepseek.com/chat/completions';
  var MODEL = 'deepseek-flash';
  var TIMEOUT_MS = 25000;
  var MEALS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };

  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  function buildContext(date, log, goals, getFood) {
    log = log || {};
    goals = goals || {};
    var meals = [];
    var totalKcal = 0;
    var totalProtein = 0;
    var count = 0;

    ['breakfast', 'lunch', 'dinner', 'snack'].forEach(function (meal) {
      var entries = ((log.meals || {})[meal] || []).map(function (entry) {
        var food = getFood ? getFood(entry.id) : null;
        var grams = Number(entry.g) || 0;
        var kcal = food ? (Number(food.kcal) || 0) * grams / 100 : null;
        var protein = food ? (Number(food.p) || 0) * grams / 100 : null;
        if (food) {
          totalKcal += kcal;
          totalProtein += protein;
          count++;
        }
        return {
          name: food ? food.name : '已删除或无法识别的食物',
          grams: grams,
          kcal: kcal == null ? null : Math.round(kcal),
          protein: protein == null ? null : round1(protein)
        };
      });
      meals.push({ key: meal, label: MEALS[meal], entries: entries });
    });

    return {
      date: date,
      goals: { kcal: Number(goals.kcal) || 0, protein: Number(goals.protein) || 0 },
      totals: { kcal: Math.round(totalKcal), protein: round1(totalProtein), count: count },
      meals: meals
    };
  }

  function formatMeal(meal) {
    if (!meal.entries.length) return meal.label + '：未记录';
    return meal.label + '：' + meal.entries.map(function (item) {
      var kcal = item.kcal == null ? '热量未知' : item.kcal + ' kcal';
      var protein = item.protein == null ? '蛋白质未知' : item.protein + ' g 蛋白质';
      return item.name + ' ' + item.grams + 'g（约 ' + kcal + '，' + protein + '）';
    }).join('；');
  }

  function buildMessages(context) {
    var system = '你是一位严格、直接、务实的饮食分析助手。只依据输入的当天饮食记录作答，' +
      '不得编造未记录的食物、克重或营养值。不要做医疗诊断。用中文按下面四部分回答：' +
      '1. 热量与蛋白质是否达标，写清还差或超出多少；2. 主要缺口或问题；' +
      '3. 下一餐具体吃什么、约多少克，优先使用常见食物；4. 若记录不完整或估算有误差，指出需要补记什么。' +
      '语气直接，不写鸡汤、空泛鼓励或“加油”等表述。';
    var user = '分析以下今日饮食记录：\n' +
      '日期：' + context.date + '\n' +
      '目标：热量 ' + context.goals.kcal + ' kcal，蛋白质 ' + context.goals.protein + ' g\n' +
      '已记录合计：热量 ' + context.totals.kcal + ' kcal，蛋白质 ' + context.totals.protein +
      ' g，共 ' + context.totals.count + ' 项\n' +
      context.meals.map(formatMeal).join('\n') +
      '\n请严格按系统要求输出四部分，下一餐建议要给出食物名称和大致份量。';
    return [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ];
  }

  function createRequest(context, apiKey) {
    return {
      url: ENDPOINT,
      options: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + String(apiKey || '').trim()
        },
        body: JSON.stringify({
          model: MODEL,
          messages: buildMessages(context),
          temperature: 0.2,
          max_tokens: 700,
          stream: false
        })
      }
    };
  }

  function responseText(json) {
    var content = json && json.choices && json.choices[0] &&
      json.choices[0].message && json.choices[0].message.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('DeepSeek 返回了空内容或无法识别的格式');
    }
    return content.trim();
  }

  function parseResponseText(raw) {
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new Error('DeepSeek 返回内容不是有效 JSON');
    }
    return responseText(parsed);
  }

  function responseDetail(bodyText) {
    if (!bodyText) return '';
    try {
      var parsed = JSON.parse(bodyText);
      var detail = (parsed.error && parsed.error.message) || parsed.message || '';
      return String(detail).replace(/\s+/g, ' ').trim().slice(0, 180);
    } catch (e) {
      return '';
    }
  }

  function errorFor(status, bodyText) {
    var detail = responseDetail(bodyText);
    var suffix = detail ? ' 服务端说明：' + detail : '';
    if (status === 401) return 'API Key 无效或已失效（HTTP 401）。请在「我的」里更换 Key。' + suffix;
    if (status === 402) return 'DeepSeek 账户余额不足（HTTP 402）。充值后重试。' + suffix;
    if (status === 403) return 'API Key 没有调用权限（HTTP 403）。请检查账户状态。' + suffix;
    if (status === 429) return '请求过于频繁或额度受限（HTTP 429）。稍后再试。' + suffix;
    if (status === 400) return '请求参数、模型名或账户状态不被 API 接受（HTTP 400）。' + suffix;
    if (status >= 500) return 'DeepSeek 服务暂时不可用（HTTP ' + status + '）。' + suffix;
    return 'DeepSeek API 请求失败（HTTP ' + status + '）。' + suffix;
  }

  function networkError(error) {
    var name = error && error.name;
    var message = String((error && error.message) || error || '');
    if (name === 'AbortError') return '请求超过 ' + Math.round(TIMEOUT_MS / 1000) + ' 秒，已停止等待。请检查网络后重试。';
    if (name === 'TypeError' || /failed to fetch|load failed|networkerror|network request failed/i.test(message)) {
      return '网络连接失败，或浏览器跨域策略拦截了对 DeepSeek 的请求。请检查网络后重试；若仍失败，请确认当前浏览器访问 api.deepseek.com 时未被 CORS 拦截。';
    }
    return message || '调用 DeepSeek 时发生未知错误';
  }

  root.DietAI = {
    ENDPOINT: ENDPOINT,
    MODEL: MODEL,
    TIMEOUT_MS: TIMEOUT_MS,
    buildContext: buildContext,
    buildMessages: buildMessages,
    createRequest: createRequest,
    parseResponseText: parseResponseText,
    errorFor: errorFor,
    networkError: networkError
  };
})(window);

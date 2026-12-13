/* 训练计划：动作库 + 每周安排 + 视频链接
   —— 面向需要保护膝盖、腰部和控制日常负荷的人。
   —— 三个普拉提日以臀腿和核心为主，不追求练出汗。
   —— 全部动作都在一张瑜伽垫上完成，不需要器械。 */
(function (g) {
  'use strict';

  var V = 'https://www.bilibili.com/video/';
  var S = 'https://search.bilibili.com/all?keyword=';
  function search(k) { return S + encodeURIComponent(k); }

  // 整套跟练（普拉提为主，选的都是慢速控速、无跳跃）
  var FOLLOW = [
    { title: '10 分钟普拉提｜快速缓解腰痛（教练本人有腰突）', url: V + 'BV1DKpdedEmj/', tag: '腰' },
    { title: '30 分钟全身普拉提｜无器械居家，慢速控速、不伤膝', url: V + 'BV1Ctb56HEHa/', tag: '全身' },
    { title: '30 分钟垫上普拉提｜腰腹臀腿，带动作口令', url: V + 'BV1pk876YEog/', tag: '全身' },
    { title: '膝盖强化 11 分钟跟练（初阶→进阶）', url: V + 'BV1ah9gBnEuY/', tag: '膝' },
    { title: '半月板损伤：3 个黄金动作重建膝关节功能', url: V + 'BV1hQNAeYEWJ/', tag: '膝' },
    { title: '靠墙静蹲到底该不该练？康复师辨析', url: V + 'BV1MscszTEJH/', tag: '膝' },
    { title: '臀桥标准做法（腰酸=动作错了）', url: V + 'BV1z7Awz8E7V/', tag: '臀' },
    { title: '蚌式开合超详细教程（臀中肌）', url: V + 'BV1Cm7pzhE8R/', tag: '臀' },
    { title: '死虫式：这样做核心才真正发力', url: V + 'BV1q28m63ELB/', tag: '核心' }
  ];

  var EX = {
    'breath': {
      name: '普拉提呼吸（热身）', dose: '鼻吸口呼，8–10 次',
      cues: ['吸气肋骨向两侧打开，呼气收紧下腹', '全程腰椎保持中立，不塌腰'],
      tags: ['核心'], contra: [], url: '', search: search('普拉提 呼吸 训练 肋骨')
    },
    'quad-set': {
      name: '股四头肌等长收缩', dose: '每个角度保持 10 秒 × 10 次',
      cues: ['膝下垫毛巾卷，用力往下压', '关节不动，只绷紧大腿前侧'],
      tags: ['膝', '腿'], contra: [], url: '', search: search('股四头肌等长收缩 康复')
    },
    'slr': {
      name: '直腿抬高', dose: '保持 5 秒 × 12 次 × 2 组 / 侧',
      cues: ['另一条腿屈膝踩床，患腿伸直', '抬到 30–45° 就够，腰别离地'],
      tags: ['膝', '腿'], contra: [], url: '', search: search('直腿抬高 标准动作 康复')
    },
    'bridge': {
      name: '臀桥', dose: '15 次 × 2–3 组',
      cues: ['屈膝约 60°，用臀部顶起', '腰不要塌，顶峰夹紧 1 秒'],
      tags: ['臀', '腿'], contra: ['extension'], url: V + 'BV1z7Awz8E7V/', search: search('臀桥 正确做法')
    },
    'bridge-march': {
      name: '桥式行军（进阶）', dose: '每侧 8 次 × 2 组',
      cues: ['先顶起臀桥、骨盆稳定，再交替抬脚', '骨盆一歪就退回普通臀桥'],
      tags: ['臀', '腿'], contra: ['extension'], url: '', search: search('桥式行军 臀桥 进阶')
    },
    'clamshell': {
      name: '蚌式开合（可加弹力带）', dose: '15 次 × 2–3 组 / 侧',
      cues: ['侧卧屈膝，骨盆不要翻转', '只用臀部发力打开膝盖'],
      tags: ['臀', '腿'], contra: [], url: V + 'BV1Cm7pzhE8R/', search: search('蚌式开合 臀中肌')
    },
    'side-leg-raise': {
      name: '侧卧抬腿', dose: '15 次 × 2 组 / 侧',
      cues: ['身体成一条直线，别翻髋', '慢起慢落，脚尖朝前'],
      tags: ['臀', '腿'], contra: [], url: '', search: search('侧卧抬腿 臀中肌 标准动作')
    },
    'side-leg-circle': {
      name: '侧卧画圈', dose: '每侧 8–10 圈 × 2 组',
      cues: ['小幅度、控制住，不要甩腿', '腰不舒服就改成前后摆腿'],
      tags: ['臀', '腿'], contra: [], url: '', search: search('侧卧画圈 普拉提 臀中肌')
    },
    'donkey-kick': {
      name: '四足后踢（驴踢）', dose: '每侧 12 次 × 2 组',
      cues: ['四点支撑，腰背平直', '脚跟往天花板推，别塌腰'],
      tags: ['臀', '腿'], contra: ['extension'], url: '', search: search('四足后踢 驴踢 臀大肌')
    },
    'standing-abduction': {
      name: '扶墙站姿外展', dose: '每侧 15 次 × 2 组',
      cues: ['扶墙站稳，腿向侧后方抬', '骨盆不要歪，慢起慢落'],
      tags: ['臀', '腿'], contra: ['standing'], url: '', search: search('站姿 髋外展 弹力带')
    },
    'birddog': {
      name: '鸟狗式', dose: '每侧 8–10 次 × 2 组',
      cues: ['对侧手脚伸出，腰椎保持不动', '想象腰上放了一杯水不能洒'],
      tags: ['腰', '核心'], contra: [], url: '', search: search('鸟狗式 标准动作 腰突')
    },
    'deadbug': {
      name: '死虫式', dose: '每侧 8–10 次 × 2 组',
      cues: ['先收紧核心，下背贴地', '对侧手脚慢慢伸，别憋气'],
      tags: ['腰', '核心'], contra: [], url: V + 'BV1q28m63ELB/', search: search('死虫式 正确做法')
    },
    'sideplank': {
      name: '侧桥（屈膝改良版）', dose: '每侧 15–20 秒 × 2 组',
      cues: ['膝盖弯曲着地，身体成一条线', '腰不舒服就改成靠墙站'],
      tags: ['腰', '核心'], contra: [], url: '', search: search('侧桥 屈膝 改良 腰突')
    },
    'wallsit': {
      name: '靠墙静蹲（30–45°）', dose: '20–30 秒 × 3 组',
      cues: ['膝屈只到 30–45°，不要蹲深', '膝盖不超过脚尖，背贴墙'],
      tags: ['膝', '腿'], contra: ['deepFlexion', 'standing'], url: V + 'BV1MscszTEJH/', search: search('靠墙静蹲 正确角度')
    },
    'calf': {
      name: '扶墙提踵', dose: '20 次 × 3 组',
      cues: ['扶墙保持平衡，慢起慢落', '小腿是走路的第二心脏'],
      tags: ['腿'], contra: ['standing'], url: '', search: search('提踵 小腿 训练')
    },
    'upper': {
      name: '坐姿上肢（弹力带/哑铃）', dose: '划船 + 推举 各 12 次 × 2 组',
      cues: ['靠背支撑，别俯身弯腰', '腰突期避免俯身划船'],
      tags: ['上肢'], contra: ['spinalLoad'], url: '', search: search('坐姿 弹力带 划船 推举')
    },
    'bike': {
      name: '卧式固定单车', dose: '20–30 分钟',
      cues: ['坐垫调高，踩到底膝盖微屈', '低阻力快频率，别猛蹬'],
      tags: ['有氧'], contra: [], url: '', search: search('卧式单车 膝盖 康复')
    },
    'walk': {
      name: '平地散步（在步数预算内）', dose: '10–15 分钟 × 2–3 次',
      cues: ['分段走，不要一次走完', '走完第二天肿了就减量'],
      tags: ['有氧'], contra: [], url: '', search: search('膝盖 平地 快走 姿势')
    }
  };

  // 不按星期排，按「轮换队列」：练完 A 就轮到 B，空几天只是顺延。
  // 三个普拉提日都优先臀腿，符合「腿部肌肉量偏少」的判断。
  var SESSIONS = {
    '常规': [
      {
        key: 'A', title: '普拉提 A · 臀腿', min: 30, follow: 'BV1Ctb56HEHa',
        ex: ['breath', 'bridge', 'clamshell', 'side-leg-raise', 'side-leg-circle', 'deadbug']
      },
      {
        key: 'B', title: '普拉提 B · 核心 + 臀', min: 25, follow: 'BV1DKpdedEmj',
        ex: ['breath', 'donkey-kick', 'birddog', 'bridge-march', 'deadbug']
      },
      {
        key: 'C', title: '普拉提 C · 腿部力量', min: 25, follow: 'BV1ah9gBnEuY',
        ex: ['quad-set', 'slr', 'wallsit', 'calf', 'bridge', 'side-leg-raise']
      }
    ],
    '仅核心': [
      {
        key: 'K', title: '核心三件套', min: 15, follow: 'BV1DKpdedEmj',
        ex: ['breath', 'birddog', 'deadbug', 'sideplank']
      }
    ],
    '有氧': [
      { key: 'S', title: '平地散步（步数预算内）', min: 20, ex: ['walk'] },
      { key: 'B', title: '卧式固定单车', min: 20, ex: ['bike'] }
    ]
  };

  g.PLAN = { EX: EX, SESSIONS: SESSIONS, FOLLOW: FOLLOW };
  if (typeof module !== 'undefined' && module.exports) module.exports = g.PLAN;
})(typeof window !== 'undefined' ? window : globalThis);

/* 依据库：App 里每条规则到底是「有证据」还是「经验值」。
   诚实标注比看起来专业更重要——经验值可以被医生推翻，证据不会。 */
(function (g) {
  'use strict';

  var ITEMS = [
    {
      id: 'meniscus-surgery',
      title: '退变性半月板撕裂：先保守，不急着手术',
      claim: '对退变性（磨损性）半月板撕裂，关节镜手术的效果并不优于规范的物理治疗，多数人可以先做 3–6 个月保守治疗。',
      strength: '高',
      source: 'METEOR 试验（Katz 等，NEJM 2013）、FIDELITY 试验（Sihvonen 等，NEJM 2013）',
      applies: '决定了 App 不催手术，而是先做减重 + 肌力'
    },
    {
      id: 'weight-knee-load',
      title: '减重直接减少膝关节负荷',
      claim: '体重每减少 1 kg，走路时膝关节承受的力约减少 4 kg（每一步）。减 5kg 相当于每步少压 20kg。',
      strength: '高',
      source: 'Messier 等，Arthritis & Rheumatism 2005;52(7):2026-2032（PMID 15986358）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/15986358/',
      applies: '决定了「减重是护膝第一手段」这条主线'
    },
    {
      id: 'pilates-lbp',
      title: '普拉提对慢性腰痛有效',
      claim: '和常规护理相比，普拉提能减轻慢性腰痛、改善功能；但和别的运动疗法相比优势不明显，属于「能动起来就好」的一类。',
      strength: '中',
      source: '2025 年身心运动网状 Meta 分析（普拉提 vs 常规护理 SMD −1.56，中等确定性）；Cochrane 综述 CD014691',
      url: 'https://www.sciencedirect.com/science/article/pii/S0965229925001852',
      applies: '所以把训练改成普拉提为主，但**不宣称它能治半月板**'
    },
    {
      id: 'pilates-knee',
      title: '普拉提对膝关节炎/半月板没有直接证据',
      claim: '目前没有高质量研究证明普拉提能改善半月板损伤或膝骨关节炎本身。它在这里的作用是「安全地把臀腿肌肉练起来」，不是治病。',
      strength: '低',
      source: '未检索到针对半月板损伤的普拉提 RCT',
      applies: '训练页里普拉提只标注为「练肌肉」，不标注为「治疗」'
    },
    {
      id: 'protein',
      title: '减脂期蛋白质 1.2–1.6 g/kg',
      claim: '减重期间提高蛋白摄入有助于保住肌肉，尤其对中年以上人群；本 App 取 1.2 g/kg 并设 110g 上限。',
      strength: '中高',
      source: '多篇营养综述与共识（如 J Nutr 2025 关于体重管理期蛋白摄入的综述）',
      applies: '目标蛋白 = 体重 × 1.2'
    },
    {
      id: 'resistance',
      title: '抗阻训练在减重期保肌肉',
      claim: '单纯节食会同时掉脂肪和肌肉；配合抗阻训练能明显减少肌肉流失。',
      strength: '高',
      source: '运动营养与肥胖管理领域的普遍共识',
      applies: '所以即使膝盖不好，也要保留肌力训练而不是只做有氧'
    },
    {
      id: 'leg-muscle',
      title: '腿部肌肉量少 → 优先练臀腿',
      claim: '股四头肌和臀肌是膝关节的动态稳定结构，肌力不足会让关节承受更多压力。这是医生的判断，也符合康复逻辑。',
      strength: '中',
      source: '膝骨关节炎康复共识普遍将股四头肌力量训练列为核心',
      applies: '三个普拉提日都围绕臀腿'
    },
    {
      id: 'steps-cap',
      title: '步数上限 = 发炎阈值的 65%',
      claim: '这是**经验值**，不是指南。逻辑是：已知「走 N 步会肿」，就先在 0.65N 附近活动，给组织留恢复余量。',
      strength: '经验值',
      source: '无直接文献支持；属于负荷管理（load management）的常见做法',
      applies: '可以在「我的 → 走路预算」里改，或听医生的'
    },
    {
      id: 'ten-percent',
      title: '每周加量不超过 10%',
      claim: '这也是**经验值**。运动损伤领域常说的「10% 规则」缺乏高质量证据支持，只是一个保守的默认值。',
      strength: '经验值',
      source: '无高质量 RCT 支持；仅作为避免突增负荷的保守设定',
      applies: '可以在规则 JSON 里把 stepsAdjustPct 改大或改小'
    },
    {
      id: 'pain-rule',
      title: '疼痛 ≤3/10 可继续，次日加重就退档',
      claim: '临床康复中常用的自我监控方法，不是精确阈值。',
      strength: '经验值',
      source: '康复临床惯例',
      applies: '决定「能不能加量」的判断'
    },
    {
      id: 'mcgill',
      title: '麦吉尔三大项（鸟狗、侧桥、改良卷腹）',
      claim: '针对腰背的耐力与稳定训练，有一定证据支持其改善腰痛和功能，但并非唯一方案。',
      strength: '中',
      source: 'McGill 脊柱生物力学研究体系及相关临床研究',
      applies: '「仅核心」模式里的三个动作'
    },
    {
      id: 'lumbar-conservative',
      title: '腰椎间盘突出多数可保守治疗',
      claim: '大多数腰突患者经过 4–6 周保守治疗症状会改善，手术有明确指征（进行性肌力下降、马尾综合征等）。',
      strength: '高',
      source: '腰突诊疗指南的普遍共识',
      applies: '所以 App 先做核心训练 + 负荷管理，出现红旗症状才催就医'
    }
  ];

  g.EVIDENCE = ITEMS;
  if (typeof module !== 'undefined' && module.exports) module.exports = ITEMS;
})(typeof window !== 'undefined' ? window : globalThis);

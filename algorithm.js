// 点名算法配置：层次区间使用班级位次分位数，不使用成绩率。
const ALGORITHM_DEFAULTS = {
  configVersion: 6, candidateCount: 4,
  recentDecay: 0.58, recoveryPerCall: 0.12, focusBoost: 1.65, basisExamCount: 3, historyRule: 'twoMonths', repeatCooldownDays: 1, lowScorePercentile: 0.60, zeroRecentBoost: 1.5, shortcutClasses: [],
  // 段排名参照池：这些班“不参与段排名”（一般是平时不一起考、只在期中期末加入的重点班）
  poolExclude: [],
  // 班级分析的分段参数（百分数：15 = 段前 15%），阈值在“设置 → 班级分析”或班级分析页顶部改
  classTopPct: 15, classBottomPct: 20,
  difficulty: {
    1: { minPercentile: 0.60, maxPercentile: 1.00 },
    2: { minPercentile: 0.25, maxPercentile: 0.75 },
    3: { minPercentile: 0.00, maxPercentile: 0.35 }
  }
};
// “近期点名次数”规则：设置页下拉与点名页说明共用同一份定义，保证两处文案一致。
const HISTORY_RULE_OPTIONS = [['all','总计'],['calls20','近20次点名'],['calls30','近30次点名'],['calls50','近50次点名'],['week','近1周'],['twoWeeks','近2周'],['month','近1月'],['twoMonths','近2月'],['threeMonths','近3月'],['halfYear','近半年']];
// 候选人数只允许这几个值（设置页是下拉，不能手动输入）；旧数据里的其它值一律“向上取到允许值”（3 → 4）
const CANDIDATE_CHOICES = [1, 2, 4];
function normalizeCandidateCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return ALGORITHM_DEFAULTS.candidateCount;
  return CANDIDATE_CHOICES.find(a => n <= a) || CANDIDATE_CHOICES[CANDIDATE_CHOICES.length - 1];
}
const HISTORY_RULE_DAYS = { week:7, twoWeeks:14, month:30, twoMonths:60, threeMonths:90, halfYear:182 };
// 点名冷却时间：0 天＝不限制；1 天＝当天不重复；2/3 天＝近 2/3 个自然日内点过名的不再进候选。
const REPEAT_COOLDOWN_CHOICES = [0,1,2,3];
const REPEAT_COOLDOWN_LABELS = {
  0: '0天（不限制）',
  1: '1天（当天不重复点名）',
  2: '2天内不重复点名',
  3: '3天内不重复点名'
};
// value 为空/非法时：有旧设置 sameDayRepeat 就按它迁移（allow→0 天，其它→1 天），否则默认 1 天
function normalizeRepeatCooldownDays(value,legacySameDayRepeat){
  const n=Number(value);
  if(value!==undefined&&value!==null&&String(value).trim()!==''&&REPEAT_COOLDOWN_CHOICES.includes(n))return n;
  if(legacySameDayRepeat!==undefined)return String(legacySameDayRepeat)==='allow'?0:1;
  return 1;
}
function repeatCooldownDays(config){
  const c=config||{};
  return normalizeRepeatCooldownDays(c.repeatCooldownDays,c.sameDayRepeat);
}
// 这位学生是否还在“点名冷却时间”内（按自然日算，含当天；0 天永远返回 false）
function calledWithinCooldown(studentId,config,history){
  if(!studentId)return false;
  const days=repeatCooldownDays(config||(typeof state!=='undefined'?state.settings:null));
  if(days<=0)return false;
  const cutoff=localDayKey(new Date(Date.now()-(days-1)*86400000));
  const rows=history||((typeof state!=='undefined'&&state.history)||[]);
  return rows.some(h=>h&&h.studentId===studentId&&localDayKey(h.at)>=cutoff);
}
function historyRuleLabel(rule) { const found = HISTORY_RULE_OPTIONS.find(([value]) => value === String(rule)); return found ? found[1] : '近2月'; }
function historyRuleWindow(rule) {
  const value = String(rule || 'twoMonths');
  if (value.startsWith('calls')) return `最近 ${Math.max(1, Number(value.slice(5)) || 20)} 次点名记录`;
  const days = HISTORY_RULE_DAYS[value];
  return days ? `最近 ${days} 天内的点名记录` : '全部历史点名记录';
}
function mergeConfig(saved) {
  let source = saved || {};
  // v3 → v4：默认候选人数由 3 改为 4。只跟随仍停留在旧默认值 3 的设置，用户手动改过的值不动。
  if (Number(source.configVersion || 0) < 4 && Number(source.candidateCount) === 3) source = { ...source, candidateCount: 4 };
  // v4 → v5：候选人数改成只能选 1/2/4（下拉），历史遗留的其它数值统一向上取到允许值
  if (Number(source.configVersion || 0) < 5) source = { ...source, candidateCount: normalizeCandidateCount(source.candidateCount) };
  // v5 → v6：把“当天允许重复点名”（sameDayRepeat）换成“点名冷却时间”天数
  if(Number(source.configVersion || 0) < 6) source = { ...source, repeatCooldownDays: normalizeRepeatCooldownDays(source.repeatCooldownDays, source.sameDayRepeat) };
  const savedDifficulty = source.difficulty || {};
  const difficulty = {};
  [1, 2, 3].forEach(key => {
    const fallback = ALGORITHM_DEFAULTS.difficulty[key];
    const savedRange = savedDifficulty[key] || {};
    const min=Number(savedRange.minPercentile),max=Number(savedRange.maxPercentile);
    const safeMin=Number.isFinite(min)?Math.max(0,Math.min(1,min)):fallback.minPercentile;
    const safeMax=Number.isFinite(max)?Math.max(safeMin,Math.min(1,max)):fallback.maxPercentile;
    difficulty[key] = { minPercentile:safeMin, maxPercentile:safeMax };
  });
  const next = { ...ALGORITHM_DEFAULTS, ...source, configVersion: 6, difficulty };
  delete next.historyWindow; // 早期版本的“最近点名统计窗口”，已无任何作用
  const numeric=(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback;
  next.candidateCount=normalizeCandidateCount(numeric(next.candidateCount,ALGORITHM_DEFAULTS.candidateCount));
  next.recentDecay=Math.max(0,Math.min(0.999,numeric(next.recentDecay,ALGORITHM_DEFAULTS.recentDecay)));
  next.recoveryPerCall=Math.max(0,Math.min(1,numeric(next.recoveryPerCall,ALGORITHM_DEFAULTS.recoveryPerCall)));
  next.focusBoost=Math.max(0,numeric(next.focusBoost,ALGORITHM_DEFAULTS.focusBoost));
  next.basisExamCount=Math.max(1,Math.min(50,numeric(next.basisExamCount,ALGORITHM_DEFAULTS.basisExamCount)));
  next.lowScorePercentile=Math.max(0,Math.min(1,numeric(next.lowScorePercentile,ALGORITHM_DEFAULTS.lowScorePercentile)));
  next.zeroRecentBoost=Math.max(0,numeric(next.zeroRecentBoost,ALGORITHM_DEFAULTS.zeroRecentBoost));
  next.shortcutClasses = Array.isArray(next.shortcutClasses) ? next.shortcutClasses : [];
  // 段排名参照池：去重、规范成班级名；空数组合法（＝全部班都参与）
  next.poolExclude = (Array.isArray(next.poolExclude) ? next.poolExclude : [])
    .map(v => normalizeClassName(v))
    .filter((v, i, a) => v && a.indexOf(v) === i);
  next.historyRule = ['calls20','calls30','calls50','week','twoWeeks','month','twoMonths','threeMonths','halfYear','all'].includes(String(next.historyRule)) ? String(next.historyRule) : 'twoMonths';
  next.repeatCooldownDays = normalizeRepeatCooldownDays(next.repeatCooldownDays, next.sameDayRepeat);
  delete next.sameDayRepeat;
  // 班级分析：段前/段后百分比各自 2–50，且两者之和不超过 90（中间段要留一点）
  next.classTopPct = Math.max(2, Math.min(50, numeric(next.classTopPct, ALGORITHM_DEFAULTS.classTopPct)));
  next.classBottomPct = Math.max(2, Math.min(50, numeric(next.classBottomPct, ALGORITHM_DEFAULTS.classBottomPct)));
  if (next.classTopPct + next.classBottomPct > 90) {
    next.classTopPct = Math.min(next.classTopPct, 50);
    next.classBottomPct = Math.min(next.classBottomPct, 90 - next.classTopPct);
  }
  return next;
}
function recentHistoryEntries(history, studentId, config) {
  const rows = history.filter(x => x.studentId === studentId).sort((a,b) => String(b.at).localeCompare(String(a.at)));
  const rule = String(config?.historyRule || 'twoMonths');
  if (rule === 'all') return rows;
  if (rule.startsWith('calls')) return rows.slice(0, Math.max(1, Number(rule.slice(5)) || 20));
  const days = HISTORY_RULE_DAYS[rule] || 60;
  const cutoff = Date.now() - days * 86400000;
  return rows.filter(x => Date.parse(x.at) >= cutoff);
}
function rankValue(student) {
  const rawRate = student?.scoreRate;
  const scoreRate = Number(rawRate);
  if (rawRate !== null && rawRate !== undefined && Number.isFinite(scoreRate)) return -scoreRate;
  const value = Number(String(student?.classRank ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(value) && value > 0 ? value : null;
}
function rankedPool(students) {
  return [...students].sort((a, b) => {
    const ar = rankValue(a), br = rankValue(b);
    if (ar === null && br === null) return String(a.id).localeCompare(String(b.id));
    if (ar === null) return 1;
    if (br === null) return -1;
    return ar - br || (Number(a.classRank) || 999999) - (Number(b.classRank) || 999999) || String(a.id).localeCompare(String(b.id));
  });
}
function difficultyRange(count, difficulty, config) {
  const range = config.difficulty[String(difficulty)] || config.difficulty[2];
  const start = Math.max(1, Math.ceil(count * Number(range.minPercentile)));
  const end = Math.min(count, Math.max(start, Math.ceil(count * Number(range.maxPercentile))));
  return { start, end };
}
function recommendationScore(student, history, config) {
  const recent = recentHistoryEntries(history, student.id, config);
  const decay = recent.reduce((total, _entry, index) => total + Math.pow(config.recentDecay, index + 1), 0);
  const cooling = Math.max(0.2, 1 - decay * Math.max(0.1, config.recoveryPerCall * 3));
  const rateFactor = Number.isFinite(Number(student.scoreRate)) ? 0.75 + Number(student.scoreRate) * 0.5 : 1;
  const lowScoreBoost = student.lowScoreNoRecent ? Number(config.zeroRecentBoost || 1) : 1;
  // 特别关注的学生：除非手动取消关注，否则不参与“越点越低”的近期冷却衰减
  const recencyFactor = student.focus ? 1 : cooling;
  return Math.max(0.0001, recencyFactor * (student.focus ? config.focusBoost : 1) * rateFactor * lowScoreBoost);
}
function weightedSample(scored, count) {
  const pool = [...scored], selected = [];
  while (pool.length && selected.length < count) {
    const total = pool.reduce((sum, item) => sum + item.score, 0);
    let cursor = Math.random() * total, index = pool.length - 1;
    for (let i = 0; i < pool.length; i++) { cursor -= pool[i].score; if (cursor <= 0) { index = i; break; } }
    selected.push(pool[index]); pool.splice(index, 1);
  }
  return selected;
}
function chooseCandidates(students, history, absences, config) {
  const absent = new Set(absences.filter(x => x.date === localDate()).map(x => x.studentId));
  // 规则：“不参与点名”的学生始终不进候选；处于点名冷却时间内的学生也不进候选。
  // 冷却按自然日算：1 天＝当天不重复；2/3 天＝含当天在内近 2/3 个自然日点过名的不再出现；0 天＝不限制。
  const cooldownDays = repeatCooldownDays(config);
  const cooldownCutoff = cooldownDays > 0 ? localDayKey(new Date(Date.now() - (cooldownDays - 1) * 86400000)) : '';
  const recentlyCalled = cooldownDays > 0
    ? new Set(history.filter(x => x.studentId && localDayKey(x.at) >= cooldownCutoff).map(x => x.studentId))
    : new Set();
  const available = rankedPool(students.filter(s => !absent.has(s.id) && !s.noCall && !recentlyCalled.has(s.id)));
  // 本班一场成绩都没有时（例如刚导入名册），位次百分位没有意义：
  // 这时不再按“百分位”截取，全班同权进入候选，只保留上面这些排除与权重规则。
  const hasRank = available.some(s => rankValue(s) !== null);
  const range = hasRank ? difficultyRange(available.length, config.currentDifficulty || 2, config) : { start: 1, end: available.length };
  const eligible = hasRank ? available.slice(range.start - 1, range.end) : available;
  const scored = eligible.map(student => ({ student, score: recommendationScore(student, history, config),
    recentCount: recentHistoryEntries(history, student.id, config).length }));
  scored.forEach((item, index) => {
    if (!hasRank) { item.student.lowScoreNoRecent = false; item.score = recommendationScore(item.student, history, config); return; }
    const position = available.indexOf(item.student) / Math.max(1, available.length - 1);
    item.student.lowScoreNoRecent = position >= 1 - Number(config.lowScorePercentile || 0.6)
      && item.recentCount === 0;
    item.score = recommendationScore(item.student, history, config);
  });
  return weightedSample(scored, Math.min(config.candidateCount, scored.length));
}
// 注意：localDate() 定义在 core.js（本文件不再重复定义，避免两份实现只有后加载的生效）

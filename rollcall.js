// 点名页：候选取人、点名落库、缺席标记

// 候选卡头像：渲染后按“卡片真实宽度 + 列表可用高度”自动算能放多大，夹在 [下限, 上限] 之间。
// 只有点名页用这套：座位表展开时纵向紧张，1 人 / 多人用横排（头像在左）省高度；2 人用竖排大卡。
const CAND_AVATAR_MIN=38;              // 老师反馈过太小，任何情况下都不小于它
const CAND_AVATAR_MAX_TALL=104;        // 竖排大卡（头像在上）的上限
const CAND_AVATAR_MAX_ROW=96;          // 横排卡（头像在左）的上限
const CAND_AVATAR_TEXT_RESERVE=96;     // 横排时留给“姓名 + 班次/点名”的横向空间
const CAND_AVATAR_SIZE='var(--cand-avatar,38px)';   // 首帧先用下限，refitCandidateAvatars 随后写真实值



function recommend(){state.settings.currentDifficulty=state.difficulty;const currentExam=orderedExams()[0];const pool=state.students.filter(s=>s.className===state.currentClass).map(s=>({...s,...(examResult(currentExam,s)||{}),scoreRate:averageScoreRate(s)}));state.candidates=chooseCandidates(pool,state.history,state.absences,{...state.settings,currentDifficulty:state.difficulty});renderRollcall();}

async function selectStudent(id){const s=state.students.find(x=>x.id===id);if(!s)return;await DB.put({studentId:id,at:new Date().toISOString(),difficulty:state.difficulty,className:state.currentClass});state.selectedCandidate=id;await reload();state.selectedCandidate=id;state.candidates=[{student:state.students.find(x=>x.id===id),recentCount:recentHistoryEntries(state.history,id,state.settings).length}];renderRollcall();toast(`已点名：${s.name}`);}

async function markSelectedAbsent(){
  const id=state.selectedCandidate;
  if(!id)return;
  const latest=[...state.history].filter(x=>x.studentId===id).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  if(latest?.id!==undefined){await DB.remove('history',latest.id);state.history=state.history.filter(x=>x.id!==latest.id);}
  const absenceId=`${id}-${localDate()}`;
  await DB.put('absences',{id:absenceId,studentId:id,date:localDate()});
  state.absences=state.absences.filter(x=>!(x.studentId===id&&x.date===localDate()));
  state.absences.push({id:absenceId,studentId:id,date:localDate()});
  state.selectedCandidate=null;state.candidates=[];renderRollcall();toast('已撤销本次点名并标记今日缺席');
}

// 设置保存后：已经生成过候选、且尚未选中学生时，立即按新参数重抽一次；
// 其它情况也重绘一次点名页，让座位表下划线（点名冷却）等跟着新设置更新。
function refreshCandidatesAfterSettings(){
  if(!state.selectedCandidate&&state.candidates.length){recommend();return;}
  if(typeof renderRollcall==='function')renderRollcall();
}

// 候选卡排版：2 人竖排大卡（上头像下姓名）；1 人在座位表展开时用横排（省纵向高度）；
// 座位表收起/未安排座位时 1 人做成竖排单人卡；3 人以上横排紧凑。
function candidateLayout(count,seatShown){
  if(count===1)return {cols:1,tall:!seatShown};
  if(count===2)return {cols:2,tall:true};
  return {cols:seatShown?(count%2===0?2:3):2,tall:false};
}
// 一个面板“内容真正需要多高”：把某个子元素（如候选列表）替换成指定高度后，
// 累加其余子元素高度 + 内外边距。用它而不是用面板当前的 offsetHeight，
// 是因为座位面板在 flex 布局里会被拉高，多出来的空白会被误当成“座位表需要的高度”。
function panelContentNeed(el,replaceEl,replaceH){
  const cs=getComputedStyle(el);
  let h=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0)+(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0);
  [...el.children].forEach(child=>{
    const ccs=getComputedStyle(child);
    const ch=child===replaceEl?replaceH:child.offsetHeight;
    h+=ch+(parseFloat(ccs.marginTop)||0)+(parseFloat(ccs.marginBottom)||0);
  });
  return h;
}
// 按“卡片真实宽度 + 候选列表能分到的高度”算头像能放多大，写回 --cand-avatar。
// 座位表展开时：先按“内容真实需要的高度”把座位表要的留给它，剩下的全给候选列表；
// 应用后再实测一次座位图有没有富余/被挤，把差额补给候选区或从候选区收回（线性收敛，最多 4 轮）。
// 头像始终夹在 [CAND_AVATAR_MIN, 上限] 之间。
function refitCandidateAvatars(){
  const list=$('#view-rollcall .candidate-list');
  if(!list)return;
  const cards=list.querySelectorAll('.candidate');
  const listW=list.clientWidth;
  if(!listW||!cards.length)return;
  const cols=Math.max(1,Math.round(Number(list.style.getPropertyValue('--cand-cols'))||1));
  const rows=Math.max(1,Math.ceil(cards.length/cols));
  const gap=10,padV=Number(getComputedStyle(cards[0]).paddingTop.replace('px',''))||10;
  const tall=cards[0].classList.contains('candidate-tall');
  const cap=tall?CAND_AVATAR_MAX_TALL:CAND_AVATAR_MAX_ROW;
  const minCardH=(tall?CAND_AVATAR_MIN+48:CAND_AVATAR_MIN)+padV*2;   // 用下限尺寸时一张卡至少要多高
  const sizeFor=maxH=>{
    const perCard=(maxH-gap*(rows-1))/rows;
    const cardW=(listW-gap*(cols-1))/cols;
    // 竖排：头像独占一行，只需扣掉卡片上下内边距和下面两行文字；横排：还要给右边文字留出宽度
    const byWidth=tall?cardW-padV*2:cardW-CAND_AVATAR_TEXT_RESERVE;
    const byHeight=tall?perCard-padV*2-48:perCard-padV*2;
    return Math.round(Math.max(CAND_AVATAR_MIN,Math.min(cap,byWidth,byHeight)));
  };
  const apply=maxH=>{
    list.style.maxHeight=Math.round(maxH)+'px';
    const size=sizeFor(maxH);
    list.style.setProperty('--cand-avatar',size+'px');
    return size;
  };
  const body=document.querySelector('#view-rollcall .rollcall-body');
  const chart=document.querySelector('#view-rollcall .seat-chart');
  const chartPanel=chart?chart.closest('.seat-panel'):null;
  const panel=list.closest('.panel');
  if(!(body&&body.clientHeight>=200&&chart&&chartPanel&&panel)){
    list.style.removeProperty('max-height');   // 座位表没展开：交回 CSS（收起时 56vh、未安排座位时同样）
    apply(parseFloat(getComputedStyle(list).maxHeight)||Math.round((window.innerHeight||640)*0.32));
    return;
  }
  const marginOf=el=>{const cs=getComputedStyle(el);return (parseFloat(cs.marginTop)||0)+(parseFloat(cs.marginBottom)||0);};
  // 候选列表以外的占用：其它面板按实际高度，座位面板按“座位图完整显示”的需要，候选面板只算列表之外的部分
  let others=0;
  [...body.children].forEach(el=>{
    if(el===panel||el===chartPanel)return;
    others+=el.offsetHeight+marginOf(el);
  });
  const chartNeed=panelContentNeed(chartPanel,chart,chart.scrollHeight)+marginOf(chartPanel);
  const listPanelNeed=panelContentNeed(panel,list,0)+marginOf(panel);
  let budget=Math.max(rows*minCardH,body.clientHeight-chartNeed-listPanelNeed-others);
  // 实测修正：座位图还有富余就把富余补给候选区；座位图被挤就从候选区收回
  for(let pass=0;pass<4;pass++){
    const size=apply(budget);
    const delta=chart.clientHeight-chart.scrollHeight;     // >0：座位图上方还有空；<0：座位图被挤
    if(Math.abs(delta)<2)break;
    if(delta>0&&size>=cap&&list.scrollHeight<list.clientHeight-1)break;   // 头像已到上限且列表还有余量，再加也没用
    const next=Math.max(rows*minCardH,Math.round(budget+delta));
    if(next===budget)break;                                // 已被下限/上限卡住
    budget=next;
  }
}
// 转屏 / 窗口尺寸变化后重新算一次（列表不在时函数自己会返回）
window.addEventListener('resize',()=>{requestAnimationFrame(refitCandidateAvatars);});
window.addEventListener('orientationchange',()=>{setTimeout(refitCandidateAvatars,120);});

// 座位选人：座位表展开时，长按座位表开启；开启后点座位上的学生直接点名（不再进详情页）。
// 再长按一次、点提示条上的“退出”、收起座位表或换班都会关闭。
const SEAT_PICK_LONG_PRESS_MS=600;
let seatPickTimer=null,seatPickOrigin=null,seatPickSuppress=false,seatPickSuppressTimer=null;
let seatPicking=false;   // 一次点选还没写完历史时，挡住连点

function setSeatPickMode(on,opts){
  const next=Boolean(on);
  if(state.seatPickMode===next)return;
  state.seatPickMode=next;
  const panel=$('#view-rollcall .seat-panel');
  if(panel)panel.classList.toggle('seat-pick-mode',next);
  const chart=$('#seatChartRoll');
  if(chart)chart.classList.toggle('seat-pick-mode',next);
  const bar=$('#seatPickBar');
  if(bar)bar.hidden=!next;
  // 座位选人时收起底部“学困/中等/优秀”三个按钮，把空间让给座位表；退出后恢复
  const actions=$('#rollcallActions');
  if(actions)actions.hidden=next;
  const raf=fn=>{if(typeof requestAnimationFrame==='function')requestAnimationFrame(fn);else fn();};
  if(typeof refitSeats==='function')raf(refitSeats);
  if(typeof refitCandidateAvatars==='function')raf(refitCandidateAvatars);
  if(!(opts&&opts.silent))toast(next?'座位选人已开启：点座位上的姓名直接点名（再长按座位表退出）':'已退出座位选人');
}

async function pickSeatStudent(seatId){
  if(seatPicking)return;
  const seat=typeof seatById==='function'?seatById(seatId):null;
  const stu=typeof studentOfSeat==='function'?studentOfSeat(seat):null;
  if(!stu){toast('这个座位还没有安排学生');return;}
  const who=stu.displayName||stu.name;
  if(stu.noCall){toast(`${who} 已标记为“不参与点名”，先恢复再点`);return;}
  const cooldown=repeatCooldownDays(state.settings);
  if(cooldown>0&&typeof calledWithinCooldown==='function'&&calledWithinCooldown(stu.id,state.settings)){
    toast(cooldown===1?`${who} 今天已经点过名了`:`${who} 在 ${cooldown} 天冷却时间内已经点过名了`);
    return;
  }
  const absent=(state.absences||[]).some(a=>a.studentId===stu.id&&a.date===localDate());
  if(absent){toast(`${who} 今天已标记缺席`);return;}
  // 保持“座位选人”开启：点完一位可以继续点下一位；每次点各写一条点名记录，
  // 页面上“本次点名”卡显示最近点到的那位（撤销也只撤最近一条）。
  seatPicking=true;
  try{await selectStudent(stu.id);}
  catch(err){toast('点名失败：'+((err&&err.message)||'未知错误'));}
  finally{seatPicking=false;}
}

function bindSeatPickLongPress(){
  const chart=$('#seatChartRoll');
  if(!chart||chart.dataset.seatPickBound)return;
  chart.dataset.seatPickBound='1';
  chart.title='长按座位表可开启“座位选人”';
  chart.classList.toggle('seat-pick-mode',Boolean(state.seatPickMode));
  const cancel=()=>{
    if(seatPickTimer){clearTimeout(seatPickTimer);seatPickTimer=null;}
    seatPickOrigin=null;
  };
  chart.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(e.isPrimary===false)return;
    cancel();
    seatPickOrigin={x:e.clientX,y:e.clientY};
    seatPickTimer=setTimeout(()=>{
      seatPickTimer=null;seatPickOrigin=null;
      seatPickSuppress=true;
      if(seatPickSuppressTimer)clearTimeout(seatPickSuppressTimer);
      seatPickSuppressTimer=setTimeout(()=>{seatPickSuppress=false;seatPickSuppressTimer=null;},500);
      setSeatPickMode(!state.seatPickMode);
      try{if(navigator.vibrate)navigator.vibrate(15);}catch(err){}
    },SEAT_PICK_LONG_PRESS_MS);
  });
  chart.addEventListener('pointermove',e=>{
    if(!seatPickOrigin)return;
    if(Math.abs(e.clientX-seatPickOrigin.x)>10||Math.abs(e.clientY-seatPickOrigin.y)>10)cancel();
  });
  ['pointerup','pointercancel','pointerleave'].forEach(type=>chart.addEventListener(type,cancel));
  // 长按之后浏览器还会补一次 click：在图表捕获阶段吞掉，避免误开详情/误点名
  chart.addEventListener('click',e=>{
    if(!seatPickSuppress)return;
    seatPickSuppress=false;
    if(seatPickSuppressTimer){clearTimeout(seatPickSuppressTimer);seatPickSuppressTimer=null;}
    e.preventDefault();e.stopPropagation();
  },true);
  chart.addEventListener('contextmenu',e=>{e.preventDefault();});   // 长按只用来开/关座位选人，不弹系统菜单
}

function renderRollcall(){
  // 当前班级的座位表尚未加载时，先异步取一次再重绘
  if(state.currentClass&&state.seatClass!==state.currentClass&&!state.seatLoading){
    state.seatLoading=true;
    loadSeatLayout().then(()=>{state.seatLoading=false;renderRollcall();}).catch(()=>{state.seatLoading=false;});
  }
  const inClass=state.students.filter(s=>s.className===state.currentClass),rankMap=averageRankMap(inClass);
  const cooldown=repeatCooldownDays(state.settings);
  // 本班一场成绩都没有（例如只导了名册）：不再按分数分层，提示一句免得误会
  const noScores=inClass.length>0&&[...rankMap.values()].every(v=>v===null);
  // 候选是生成时的快照，标签等实时状态一律回查当前学生数据；已标记“不参与点名”的从列表里去掉
  const liveOf=c=>state.students.find(x=>x.id===c.student.id)||c.student;
  const visible=state.candidates.filter(c=>c.student.id===state.selectedCandidate||!liveOf(c).noCall);
  const emptyText=state.candidates.length?(visible.length?'':'候选中的学生都已被标记为“不参与点名”。'):'选择层次后生成候选';
  // 座位表：无人入座时折叠成一条提示；有人入座时可以点“座位表”标题收起/展开，收起后候选头像自动放大
  const seatedCount=state.seatLayout?state.seatLayout.seats.filter(s=>s.studentId).length:0;
  const seatCollapsed=Boolean(state.seatCollapsed);
  const seatPick=Boolean(state.seatPickMode)&&!seatCollapsed;
  const seatPanel=seatedCount>0?`<div class="panel seat-panel${seatCollapsed?' is-collapsed':''}${seatPick?' seat-pick-mode':''}">\
<div class="seat-panel-head">\
<h3 class="seat-panel-title" id="seatPanelToggle" title="${seatCollapsed?'点击展开座位表':'点击收起座位表'}">座位表 <span class="seat-caret" aria-hidden="true">${seatCollapsed?'▸':'▾'}</span></h3>\
<div class="seat-panel-actions">\
<select id="seatColorMode" class="seat-color-select" title="座位着色" aria-label="座位着色模式">\
<option value="none">不上色</option>\
<option value="abs">得分率（绝对）</option>\
<option value="pct">得分率（百分位）</option>\
</select>\
<button class="secondary seat-edit-btn" id="editSeatBtn">编辑座位</button>\
</div>\
</div>\
${seatCollapsed?'':'<div class="seat-pick-bar" id="seatPickBar"'+(!seatPick?' hidden':'')+'><span>座位选人：点座位上的姓名直接点名</span><button type="button" class="secondary" id="seatPickExit">退出</button></div>'}\
${seatCollapsed?'<p class="hint">座位表已收起，候选头像已放大；点上面的“座位表”即可展开。</p>':seatChartHtml(seatFitCtxFor('roll'))}\
</div>`:`<div class="panel seat-panel seat-panel-collapsed">\
<div class="seat-panel-head">\
<h3>座位表</h3>\
<div class="seat-panel-actions">\
<span class="hint">未安排座位，点“编辑座位”安排后自动启用</span>\
<button class="secondary seat-edit-btn" id="editSeatBtn">编辑座位</button>\
</div>\
</div>\
</div>`;
  // 座位表没有占屏幕（未安排座位，或已收起）时，候选项用大一号的头像
  const seatShown=seatedCount>0&&!seatCollapsed;
  // 已点名：只显示“点名结果卡”，它不再是可点按钮 —— 再点也不会重复写点名记录
  const resultCard=state.selectedCandidate?(function(){
    const live=state.students.find(x=>x.id===state.selectedCandidate);
    if(!live)return '';
    const avg=averageScoreRate(live),rank=rankMap.get(live.id);
    const pickedCand=state.candidates.find(c=>c.student.id===live.id);
    const rec=latestCallRecord(live.id);
    return `<div class="candidate-result" data-result-student="${esc(live.id)}">\
<div class="candidate-result-head">\
${avatarHtml(live,{size:56,cls:'avatar-picked'})}\
<div class="candidate-result-who">\
<strong class="${focusNameClass(live)}">${nameHtml(live,live.displayName||live.name)}</strong>${studentTags(live)}\
</div>\
<span class="candidate-result-diff">${ROLLCALL_LEVELS[state.difficulty]||''}</span>\
</div>\
<div class="candidate-result-meta">\
<span>${avg===null?'—':`${(avg*100).toFixed(1)}%`} · 班次 ${rank??'—'}</span>\
${pickedCand?`<span>近期点名次数：${pickedCand.recentCount}</span>`:''}\
</div>\
<div class="candidate-result-eval">\
<span class="hint">本次评价</span>\
<button type="button" class="eval-btn${rec&&rec.eval==='good'?' is-on is-good':''}" data-rollcall-eval="good" title="😊 满意（再点一次取消）">😊</button>\
<button type="button" class="eval-btn${rec&&rec.eval==='bad'?' is-on is-bad':''}" data-rollcall-eval="bad" title="😢 不满意（再点一次取消）">😢</button>\
<button type="button" class="secondary question-record-btn" data-rollcall-question="${esc(live.id)}" title="记录这次问的问题">✎ 记录问题</button>\
${rec&&String(rec.question||'').trim()?`<button type="button" class="student-link question-latest" data-student-questions="${esc(live.id)}" title="查看该生的问题记录">已记问题：${esc(questionSummary(rec.question,18))}</button>`:''}\
</div>\
</div>`;
  })():'';
  const candidateArea=state.selectedCandidate?resultCard
    :(function(){
      const layout=candidateLayout(visible.length,seatShown);
      const cards=visible.map(c=>{
        const live=liveOf(c),rank=rankMap.get(live.id);
        const name=`${nameHtml(live,live.displayName||live.name)}`,nameCls=focusNameClass(live);
        const meta=`<small class="candidate-meta"><span>班次 ${rank??'—'}</span><span>点名 ${c.recentCount}</span></small>`;
        const cls='candidate'+(layout.tall?' candidate-tall':'')+(visible.length===1?' candidate-single':'');
        if(layout.tall)return `<button type="button" class="${cls}" data-student="${esc(live.id)}">\
${avatarHtml(live,{size:CAND_AVATAR_SIZE})}\
<strong class="${nameCls}">${name}</strong>\
${meta}\
</button>`;
        return `<button type="button" class="${cls}" data-student="${esc(live.id)}">\
${avatarHtml(live,{size:CAND_AVATAR_SIZE})}\
<span class="candidate-main">\
<strong class="${nameCls}">${name}</strong>\
${meta}\
</span>\
</button>`;
      }).join('');
      return `<div class="candidate-list${seatShown?'':' is-roomy'}" style="--cand-cols:${layout.cols}">${visible.length?cards:`<div class="empty">${emptyText}</div>`}</div>`;
    })();
  $('#view-rollcall').innerHTML=`<div class="rollcall-body">\
${seatPanel}\
${seatedCount>0?'':'<div class="rollcall-gap"></div>'}\
<div class="panel">\
<div class="candidate-panel-head">\
<h3 class="with-help">${state.selectedCandidate?'本次点名':'本次候选'} ${panelHelpBtn('rollcall.rules','点名规则的说明')}</h3>\
<button type="button" class="secondary rollcall-stats-btn" id="rollcallStatsBtn" title="看点名统计、点名时间与点名层次统计">点名统计</button>\
</div>\
${candidateArea}${!state.selectedCandidate&&visible.length===0&&state.currentClass?`<p class="hint">${cooldown<=0?'点名冷却已关闭：当天已点名的学生也可以再次进入候选。':cooldown===1?'当天已点名的学生不会再次进入候选。':`近 ${cooldown} 天内点过名的学生不会再次进入候选。`}标记为“不参与点名”的学生不会进入候选。</p>`:''}${state.selectedCandidate?'<div class="selected-actions"><button class="danger change-student" id="markSelectedAbsent">缺席</button><button class="secondary change-student" id="undoCallBtn">撤销</button></div>':''}</div>\
</div>\
<div class="panel hero rollcall-actions" id="rollcallActions"${seatPick?' hidden':''}>\
<div class="rollcall-actions-head">\
<div class="class-name">${inClass.length?`本班 ${inClass.length} 人`:'还没有学生资料'}</div>\
<div class="question">${state.selectedCandidate?'单击层次按钮继续点名':'选择层次后生成候选'}</div>\
</div>\
<div class="difficulty-buttons">\
<button class="secondary difficulty-button ${!state.selectedCandidate&&state.difficulty===1?'active':''}" data-difficulty="1">学困</button>\
<button class="secondary difficulty-button ${!state.selectedCandidate&&state.difficulty===2?'active':''}" data-difficulty="2">中等</button>\
<button class="secondary difficulty-button ${!state.selectedCandidate&&state.difficulty===3?'active':''}" data-difficulty="3">优秀</button>\
</div>\
${noScores?'<p class="hint">本班还没有成绩，三档层次都按同权随机（不按分数分层），其余规则照旧。</p>':''}\
</div>`;
  const statsBtn=$('#rollcallStatsBtn');
  if(statsBtn)statsBtn.onclick=()=>setActiveView('history',{reset:true});
  bindPanelHelp();
  // 点“座位表”标题收起/展开；收起后候选项会换成大头像，选择记在本机
  const seatToggle=$('#seatPanelToggle');
  if(seatToggle)seatToggle.onclick=()=>{
    state.seatCollapsed=!state.seatCollapsed;
    if(state.seatCollapsed)state.seatPickMode=false;   // 收起座位表就退出座位选人
    DB.put('meta',{id:'seatCollapsed',value:state.seatCollapsed}).catch(()=>{});
    renderRollcall();
  };
  $('#editSeatBtn').onclick=()=>openSeatEditor();
  $$('#view-rollcall [data-seat]').forEach(b=>b.onclick=()=>{
    if(state.seatPickMode){pickSeatStudent(b.dataset.seat);return;}
    openStudentDetailFromSeat(b.dataset.seat);
  });
  bindSeatPickLongPress();
  $('#seatPickExit')?.addEventListener('click',()=>setSeatPickMode(false));
  const seatColorSel=$('#seatColorMode');
  if(seatColorSel){
    seatColorSel.value=seatColorModeValue();
    seatColorSel.onchange=e=>{
      state.seatColorMode=seatColorModeValue(e.target.value);
      DB.put('meta',{id:'seatColorMode',value:state.seatColorMode}).catch(()=>{});   // 记住选择，刷新后保留
      renderRollcall();
    };
  }
  refitSeats();
  requestAnimationFrame(refitSeats);
  refitCandidateAvatars();
  requestAnimationFrame(refitCandidateAvatars);
  $$('[data-difficulty]').forEach(b=>b.onclick=()=>{state.difficulty=Number(b.dataset.difficulty);state.selectedCandidate=null;recommend();});
  $$('#view-rollcall [data-student]').forEach(b=>b.onclick=()=>selectStudent(b.dataset.student));
  $$('#view-rollcall [data-rollcall-eval]').forEach(b=>b.onclick=()=>tapRollcallEval(b.dataset.rollcallEval));
  const questionBtn=$('#view-rollcall [data-rollcall-question]');
  if(questionBtn)questionBtn.onclick=()=>{
    const rec=latestCallRecord(state.selectedCandidate);
    if(!rec){toast('先点名再记录问题');return;}
    openStudentQuestions(rec.studentId,{focusId:rec.id,onClose:()=>renderRollcall()});
  };
  const questionsLink=$('#view-rollcall [data-student-questions]');
  if(questionsLink)questionsLink.onclick=()=>openStudentQuestions(questionsLink.dataset.studentQuestions,{onClose:()=>renderRollcall()});
  $('#markSelectedAbsent')?.addEventListener('click',markSelectedAbsent);
  $('#undoCallBtn')?.addEventListener('click',undoSelectedCall);
  paintRollcallEval(state.selectedCandidate?latestCallRecord(state.selectedCandidate):null);
}

// 该生最近一次点名记录（评价与问题就存在这条记录上）
function latestCallRecord(studentId){
  if(!studentId)return null;
  return [...state.history].filter(x=>String(x.studentId)===String(studentId))
    .sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0))[0]||null;
}
// 直接更新“本轮评价”那块按钮的状态，不整体重绘（避免重置候选）
function paintRollcallEval(rec){
  const value=rec?String(rec.eval||''):'';
  $$('#view-rollcall [data-rollcall-eval]').forEach(b=>{
    const on=value===b.dataset.rollcallEval;
    b.classList.toggle('is-on',on);
    b.classList.toggle('is-good',on&&b.dataset.rollcallEval==='good');
    b.classList.toggle('is-bad',on&&b.dataset.rollcallEval==='bad');
  });
}
async function tapRollcallEval(value){
  const rec=latestCallRecord(state.selectedCandidate);
  if(!rec){toast('先点名再记录评价');return;}
  const saved=await toggleHistoryEval(rec,value);
  if(saved){
    const idx=state.history.findIndex(x=>String(x.id)===String(saved.id));
    if(idx>=0)state.history[idx]=saved;
  }
  paintRollcallEval(saved);
}

// 撤销本次点名：删除刚写入的点名记录，并重新生成候选（该次的评价与问题也随之删除）
async function undoSelectedCall(){
  const id=state.selectedCandidate;
  if(!id)return;
  const latest=[...state.history].filter(x=>x.studentId===id).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  const hadReview=Boolean(latest&&(latest.eval||String(latest.question||'').trim()));
  if(latest?.id!==undefined){
    await DB.remove('history',latest.id);
    state.history=state.history.filter(x=>x.id!==latest.id);
  }
  state.selectedCandidate=null;
  state.candidates=[];
  recommend();
  toast(hadReview?'已撤销本次点名（该次的评价与问题记录一并删除）':'已撤销本次点名');
}

// 点名规则介绍：不再是页面上的一个按钮+弹窗，改成标题右边那个“？”（和其它页面一致）
// 原来“点名规则介绍”占的那一行，现在放「点名统计」入口（进统计页）
registerPanelHelp('rollcall.rules','点名规则介绍',
  () => {
    const cooldown=repeatCooldownDays(state.settings);
    return `<p><strong>近期点名次数</strong>：统计该生${historyRuleWindow(state.settings.historyRule)}的点名条数，与设置页“近期点名次数统计规则”一致（当前：${historyRuleLabel(state.settings.historyRule)}）。</p>\
<p><strong>抽中权重</strong>：近期被点得越多，抽中权重越低；<strong>近期没有被点到的学生抽中权重会升高</strong>，因此更容易被抽到。特别关注的学生不受“越点越低”的衰减影响，除非手动取消关注。</p>\
<p><strong>点名冷却时间</strong>：${cooldown<=0?'已关闭（0 天）——当天已点过的学生仍可再次进入候选。':cooldown===1?'1 天（当天不重复）——当天点过名的学生不再进入候选。':`${cooldown} 天——近 ${cooldown} 天内点过名的学生不再进入候选。`}</p>\
<p><strong>其他</strong>：标记为“不参与点名”的学生不会进入候选；成绩靠后的学生（范围见设置页）在近期零次点名时还会获得额外加权。</p>\
<p><strong>没有成绩时</strong>：如果本班一场成绩都还没有（例如只导入了名册），三档层次都按“同权随机”抽取，不按分数分层，其余规则同上。</p>\
<p><strong>座位选人</strong>：座位表展开时，长按座位表约 0.6 秒开启“座位选人”；点座位上的姓名直接点名（不再跳详情页），再长按座位表或点提示条“退出”即可关闭。</p>`;
  });

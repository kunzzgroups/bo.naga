(function(){
  'use strict';
  var STORAGE_KEY='bo_main_language';
  var DEFAULT_LANG='en';
  var supported={en:'English','zh-CN':'简体中文'};
  var originalText=new WeakMap(), originalAttrs=new WeakMap();
  var renderedText=new WeakMap(), renderedAttrs=new WeakMap();
  var busy=false, observer=null;
  /* attributes: scripts re-set title/data-tip on timers (topbar profile, action icons) without any
     childList change, so attribute writes are watched too. */
  var OBSERVER_OPTIONS={childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['placeholder','title','aria-label','data-tip','data-placeholder']};
  function lang(){ try{return localStorage.getItem(STORAGE_KEY)||DEFAULT_LANG;}catch(e){return DEFAULT_LANG;} }
  function dict(){return (window.MAIN_I18N_TRANSLATIONS||{})[lang()]||{};}
  function translated(value){
    if(lang()===DEFAULT_LANG || !value) return value;
    var d=dict(), raw=String(value), trim=raw.trim();
    if(!trim) return value;
    var hit=d[trim];
    if(hit!=null) return raw.replace(trim,hit);
    /* Labels wrapped across lines in the HTML ("Item Name\n      (Optional)") never matched a
       key: collapse inner whitespace the way the dictionary keys were written. */
    var flat=trim.replace(/\s+/g,' ');
    if(flat!==trim){ hit=d[flat]; if(hit!=null) return raw.replace(trim,hit); trim=flat; }
    var m=trim.match(/^Showing\s+([\d,]+)\s+to\s+([\d,]+)\s+of\s+([\d,]+)\s+(?:results|entries)$/i);
    if(m) return '显示 '+m[1]+' 至 '+m[2]+'，共 '+m[3]+' 条记录';
    m=trim.match(/^Showing\s+([\d,]+)\s+(?:results|entries)$/i);
    if(m) return '显示 '+m[1]+' 条记录';
    m=trim.match(/^(\d+)\s*\/\s*page$/i); if(m) return m[1]+' / 页';
    m=trim.match(/^Page\s+(\d+)\s+of\s+(\d+)$/i); if(m) return '第 '+m[1]+' 页，共 '+m[2]+' 页';
    m=trim.match(/^(\d+)\s+(?:mins?|minutes?)\s+ago$/i); if(m) return m[1]+' 分钟前';
    m=trim.match(/^(\d+)\s+(?:hrs?|hours?)\s+ago$/i); if(m) return m[1]+' 小时前';
    m=trim.match(/^(\d+)\s+days?\s+ago$/i); if(m) return m[1]+' 天前';
    m=trim.match(/^Synced\s+(\d+)\s+(?:mins?|minutes?)\s+ago$/i); if(m) return m[1]+' 分钟前已同步';
    m=trim.match(/^Synced\s+(\d+)\s+(?:hrs?|hours?)\s+ago$/i); if(m) return m[1]+' 小时前已同步';
    m=trim.match(/^(Active|Enabled|Suspended|Pending|Approved|Rejected|All)\s*\((\d+)\)$/i);
    if(m){var labels={active:'启用',enabled:'启用',suspended:'已暂停',pending:'待处理',approved:'已批准',rejected:'已拒绝',all:'全部'};return labels[m[1].toLowerCase()]+' ('+m[2]+')';}
    m=trim.match(/^Showing\s+([\d,]+)\s+to\s+([\d,]+)\s+of\s+([\d,]+)\s+(administrators|merchants|providers)$/i);
    if(m){var nouns={administrators:'个管理员',merchants:'个商户',providers:'个供应商'};return '显示 '+m[1]+' 至 '+m[2]+'，共 '+m[3]+' '+nouns[m[4].toLowerCase()];}
    m=trim.match(/^Showing\s+([\d,]+)\s+to\s+([\d,]+)\s+of\s+([\d,]+)\s+records$/i);
    if(m) return '显示 '+m[1]+' 至 '+m[2]+'，共 '+m[3]+' 条记录';
    m=trim.match(/^All\s+(.+)$/i);
    if(m && d[m[1]]) return '所有'+d[m[1]];
    m=trim.match(/^Showing\s+([\d,]+)\s+of\s+([\d,]+)\s+(?:records|entries|results)$/i);
    if(m) return '显示 '+m[1]+' 条，共 '+m[2]+' 条记录';
    m=trim.match(/^([↑↓→])\s*(\S+)\s+vs\s+last\s+(\d+)\s+days?$/i);
    if(m) return m[1]+' '+m[2]+' 较前 '+m[3]+' 天';
    m=trim.match(/^([+\-−]?\d+(?:\.\d+)?%)\s+vs\s+last\s+(\d+)\s+days?$/i);
    if(m) return '较前 '+m[2]+' 天 '+m[1];
    m=trim.match(/^\+(\d+)\s+in\s+last\s+(\d+)\s+days?$/i); if(m) return '近 '+m[2]+' 天 +'+m[1];
    m=trim.match(/^(\d+)\s+active\s+now$/i); if(m) return '当前 '+m[1]+' 个活跃';
    m=trim.match(/^(\d+)\s+need\s+review$/i); if(m) return m[1]+' 项待审核';
    m=trim.match(/^(\d+)\s+ops$/i); if(m) return m[1]+' 次操作';
    m=trim.match(/^(\d+)\s+fail$/i); if(m) return m[1]+' 次失败';
    m=trim.match(/^(\d+)\s+admin\s+actions?\s+tracked$/i); if(m) return '已记录 '+m[1]+' 次管理员操作';
    m=trim.match(/^(\d+)\s+admin\s+actions?\s+·\s+(\d+)\s+failed\s+logins?$/i); if(m) return m[1]+' 次管理员操作 · '+m[2]+' 次登录失败';
    m=trim.match(/^Automatic sync enabled\s*•\s*Last updated today at\s+(\d{1,2}:\d{2})\s*([A-Z]{2,5})?$/);
    if(m) return '已开启自动同步 • 今天 '+m[1]+(m[2]?' '+m[2]:'')+' 更新';
    m=trim.match(/^\(Day\s+(\d+)\s*[–-]\s*(\d+)\s+plateau\)$/i);
    if(m) return '（第 '+m[1]+'–'+m[2]+' 天持平）';
    m=trim.match(/^Turnover & 消耗分数 · (\d+) providers? · ready for Excel$/);
    if(m) return '流水与消耗分数 · '+m[1]+' 个供应商 · 可导出 Excel';
    m=trim.match(/^(.+?)\s+([-–])\s+Select end date$/);
    if(m && (datesOnly(m[1])||/^\d{2}\/\d{2}\/\d{4}$/.test(m[1]))) return zhDates(m[1])+' '+m[2]+' 请选择结束日期';
    for(var i=0;i<PATTERNS.length;i++){
      m=trim.match(PATTERNS[i][0]);
      if(!m) continue;
      var out=PATTERNS[i][1];
      if(typeof out==='function'){ out=out(m,d); if(out==null) continue; return out; }
      return trim.replace(PATTERNS[i][0],out);
    }
    /* Agent portal (agent-portal.js) strings built around a name or an amount. */
    m=trim.match(/^Good (morning|afternoon|evening), (.+)!(\s*👋)?$/);
    if(m) return {morning:'早上好',afternoon:'下午好',evening:'晚上好'}[m[1]]+'，'+(m[2]==='Agent'?'代理':m[2])+'！'+(m[3]?'👋':'');
    /* Log tables. VIP tier keys and the backend's upgrade remark ("LEVEL-platinum",
       "VIP tier upgrade reward to Platinum"); tier names outside TIER_CN stay as they are. */
    m=trim.match(/^LEVEL-([A-Za-z0-9_]+)$/); if(m) return '等级：'+(TIER_CN[m[1].toLowerCase()]||m[1]);
    m=trim.match(/^VIP tier upgrade reward to (.+)$/); if(m) return 'VIP 升级奖励：'+(TIER_CN[m[1].toLowerCase()]||m[1]);
    m=trim.match(/^Today (\d{1,2}:\d{2}(?::\d{2})?)$/); if(m) return '今天 '+m[1];
    m=trim.match(/^Yesterday (\d{1,2}:\d{2}(?::\d{2})?)$/); if(m) return '昨天 '+m[1];
    m=trim.match(/^([\d,]+) Records?$/); if(m) return m[1]+' 条记录';
    m=trim.match(/^(\d+) selected$/); if(m) return '已选 '+m[1]+' 项';
    /* Agent header clock (renderAgentHeaderClock, rewritten every second):
       "Asia/Kuala_Lumpur · 05 Dec 2026 20:38:43". Zone names follow timezone-setting.html's options. */
    m=trim.match(/^([A-Za-z]+(?:\/[A-Za-z_+-]+)+|UTC)\s*·\s*(\d{1,2} [A-Z][a-z]{2} \d{4}) (\d{1,2}:\d{2}(?::\d{2})?)$/);
    if(m && datesOnly(m[2])) return (ZONE_CN[m[1]]?ZONE_CN[m[1]]+'时间':m[1])+' · '+zhDates(m[2])+' '+m[3];
    m=trim.match(/^Showing (\d+) to (\d+) of (\d+) players$/); if(m) return '显示 '+m[1]+' 至 '+m[2]+'，共 '+m[3]+' 名玩家';
    m=trim.match(/^Minimum settlement amount is MYR ([\d,.]+)\.$/); if(m) return '最低结算金额为 MYR '+m[1]+'。';
    m=trim.match(/^Requested amount cannot exceed your available Agent Commission of MYR ([\d,.]+)\.$/);
    if(m) return '申请金额不能超过您的可用代理佣金 MYR '+m[1]+'。';
    /* Dates the pages print in English ("05 Dec 2026", "05 Dec 2026 – 05 Dec 2026", "Dec 2026",
       "(05 Dec–07 Dec)", a bare "Dec" in a month grid). Only a string that is nothing but dates
       and punctuation is rewritten, so a sentence that happens to contain a date is left to the
       dictionary. */
    if(datesOnly(trim)) return zhDates(trim);
    return value;
  }
  /* Sentence patterns: [regex, replacement]. A string replacement uses $1..; a function gets
     (match, dict) and returns null to fall through. Patterns whose captured part is itself a UI
     word look it up in the dictionary and only fire when it is known, so a name or other data in
     that position is never half-translated. First match wins; keep the specific ones first. */
  function known(d,s){
    if(d[s]!=null) return d[s];
    /* metric keys ("turnover") and audit entity codes ("ADMIN USER") reach the UI raw. */
    var title=String(s).toLowerCase().replace(/_/g,' ').replace(/(^|\s)\w/g,function(c){return c.toUpperCase();});
    return d[title]!=null ? d[title] : null;
  }
  var PATTERNS=[
    /* Audit target "ADMIN USER: #30" (entity code + id). */
    [/^([A-Z][A-Z _]+): #(\d+)$/, function(m,d){ var t=known(d,m[1]); return t==null?null:t+'：#'+m[2]; }],    /* DB menu titles with a number prefix: "2. Bussiness", "1.2 Win/Lose Report". */
    [/^(\d+\.(?:\d+\.?)*)\s+(.+)$/, function(m,d){ var t=known(d,m[2]); return t==null?null:m[1]+' '+t; }],
    [/^Account settings - (.+), (.+)$/, function(m,d){ return '账户设置 - '+m[1]+'，'+(known(d,m[2])||m[2]); }],
    [/^Clear player data for (.+)$/, '清除 $1 的玩家数据'],
    [/^View detail: (.+)$/, '查看详情：$1'],
    /* Rail/card titles "name - role" and similar "X - <known word>". */
    [/^(.+) - (.+)$/, function(m,d){ var t=known(d,m[2]); return t==null?null:m[1]+' - '+t; }],
    [/^(.+) \(Owner\)$/, '$1（所有者）'],
    [/^(.+) \(current\)$/, function(m,d){ return (known(d,m[1])||m[1])+'（当前）'; }],
    [/^(.+) Detail$/, function(m,d){ var t=known(d,m[1]); return t==null?null:t+'详情'; }],
    [/^(.+) Settlement$/, function(m,d){ var t=known(d,m[1]); return t==null?null:t+'结算'; }],
    [/^(Created|Deleted|Suspended|Activated) · (.+)$/, function(m,d){ return (known(d,m[1])||m[1])+' · '+m[2]; }],
    [/^(.+) · ([\d,]+) merchants?$/, function(m,d){ return (known(d,m[1])||m[1])+' · '+m[2]+' 个商户'; }],
    [/^Tier 1 Enterprise · ([\d,]+) providers?$/, '一级企业 · $1 个供应商'],
    [/^Tier 2 Premium · ([\d,]+) providers?$/, '二级高级 · $1 个供应商'],
    [/^Tier 3 Standard · ([\d,]+) providers?$/, '三级标准 · $1 个供应商'],
    [/^White Label VIP · ([\d,]+) providers?$/, '白标 VIP · $1 个供应商'],
    [/^(.+) · ([\d,]+) providers?$/, function(m,d){ var t=known(d,m[1]); return t==null?null:t+' · '+m[2]+' 个供应商'; }],
    [/^Synced (\d+)s ago$/, '$1 秒前已同步'],
    [/^Synced (\d+)m ago$/, '$1 分钟前已同步'],
    [/^Synced (\d+)h ago$/, '$1 小时前已同步'],
    [/^Set a new password for (.+)\.$/, '为 $1 设置新密码。'],
    [/^Delete (\d+) administrator accounts\?$/, '确定删除 $1 个管理员账户吗？'],
    [/^(\d+) administrators deleted successfully$/, '已成功删除 $1 个管理员'],
    [/^Menu #(\d+)$/, '菜单 #$1'],
    [/^Role #(\d+)$/, '角色 #$1'],
    [/^\+(\d+) more$/, '另有 $1 项'],
    [/^Save all \((\d+)\)$/, '全部保存（$1）'],
    [/^Saved (\d+) changes?\.$/, '已保存 $1 项更改。'],
    [/^Saving (\d+) \/ (\d+)\.\.\.$/, '正在保存 $1 / $2...'],
    [/^Saved (\d+) of (\d+)\. Failed: (.+)$/, '已保存 $1 / $2 项。失败：$3'],
    [/^Showing (\d+) of (\d+)\. Search to narrow down\.$/, '显示 $1 / $2 项，请搜索缩小范围。'],
    [/^(.+) #(\d+) · (\d+) fields$/, '$1 #$2 · $3 个字段'],
    [/^(.+) · (\d+) fields$/, '$1 · $2 个字段'],
    [/^\((\d+) active admins\)$/, '（$1 个活跃管理员）'],
    [/^(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?|—) by (.+)$/, '$1 · 由 $2 创建'],
    [/^(\d+) \/ (\d+) Selected$/, '已选择 $1 / $2'],
    [/^Configured with (\d+) permissions? assigned\.$/, '已配置 $1 项权限。'],
    [/^Showing ([\d,]+) to ([\d,]+) of ([\d,]+) filtered records \(([\d,]+) total\)$/, '显示 $1 至 $2，共 $3 条筛选记录（总计 $4 条）'],
    [/^Showing all ([\d,]+) merchants$/, '显示全部 $1 个商户'],
    [/^SHA-256 (\S+) · computed in your browser from this payload$/, 'SHA-256 $1 · 由浏览器根据此数据在本地计算'],
    [/^Delete merchant "(.+)"\? This cannot be undone\.$/, '删除商户“$1”？此操作无法撤销。'],
    [/^Delete (\d+) merchants\? This cannot be undone\.$/, '删除 $1 个商户？此操作无法撤销。'],
    [/^Failed to delete #(\d+)$/, '删除 #$1 失败'],
    [/^(\d+) merchants deleted successfully$/, '已成功删除 $1 个商户'],
    [/^Reclaim amount cannot exceed Provider Credit \((.+)\)\.$/, '收回金额不能超过供应商信用额度（$1）。'],
    [/^([A-Z0-9]+) discarded\.$/, '已移除 $1。'],
    [/^([A-Z0-9]+) is already in Added\. Move it to Available for the dropdown\.$/, '$1 已在“已添加”中。请将其移至“可用”以加入下拉菜单。'],
    [/^([A-Z0-9]+) moved to Added\. Move to Available, then Apply for the dropdown\.$/, '$1 已移至“已添加”。请再移至“可用”，然后点击应用以加入下拉菜单。'],
    [/^([A-Z0-9]+) added to Added\. Move to Available, then Apply for the dropdown\.$/, '$1 已加入“已添加”。请再移至“可用”，然后点击应用以加入下拉菜单。'],
    [/^Currency is not configured on the server: (.+)\. Then retry\.$/, '服务器上尚未配置以下币种：$1。请配置后重试。'],
    [/^Discard ([A-Z0-9]+)$/, '移除 $1'],
    [/^Base (-?\d+(?:\.\d+)?)% · (TO|GGR)$/, '基准 $1% · $2'],
    [/^Provider base (-?\d+(?:\.\d+)?)% · Turnover$/, '供应商基准 $1% · 流水'],
    [/^Provider base (-?\d+(?:\.\d+)?)% · House Win \/ GGR$/, '供应商基准 $1% · 平台赢利 / GGR'],
    [/^Merchant: (.+) \(#(\d+)\)$/, '商户：$1（#$2）'],
    [/^Type (CLEAR MERCHANT \d+)$/, '请输入 $1'],
    [/^(.+) \(#(\d+)\) \| Database: (.+?) \| Rows to clear: (\d+) \| Reset blocked\. Resolve all conditions before retrying\.$/, '$1（#$2）| 数据库：$3 | 待清除行数：$4 | 重置已被阻止，请先解决所有条件再重试。'],
    [/^(.+) \(#(\d+)\) \| Database: (.+?) \| Rows to clear: (\d+)$/, '$1（#$2）| 数据库：$3 | 待清除行数：$4'],
    [/^Reset rejected \(HTTP (\d+)\)\.$/, '重置被拒绝（HTTP $1）。'],
    [/^Clearing only (.+) \(#(\d+)\) in one sandbox transaction…$/, '正在以单个沙盒事务仅清除 $1（#$2）…'],
    [/^Reset completed for (.+) \(#(\d+)\)\. (\d+) rows cleared\. Other Merchant data retained\.$/, '$1（#$2）重置完成，已清除 $3 行，其他商户数据均已保留。'],
    [/^Reset not confirmed: ([\s\S]+) Verify database state before previewing again\. No automatic retry\.$/, function(m,d){ var inner=m[1].trim(); return '重置未确认：'+(known(d,inner)||inner)+' 请先核实数据库状态再重新预览，系统不会自动重试。'; }],
    [/^Assigned: (\d+) \/ (\d+) Menus$/, '已分配：$1 / $2 个菜单'],
    [/^(\d+) changes? pending verification$/, '$1 项更改待确认'],
    [/^Delete role "(.+)"$/, '删除角色“$1”'],
    [/^Delete role "([\s\S]+?)"\?\n\nThis permanently removes the role and its menu permission assignments\. Accounts still using this role may need to be reassigned first\.$/, '删除角色“$1”？\n\n此操作将永久删除该角色及其菜单权限分配。仍在使用该角色的账户可能需要先重新分配。'],
    [/^Role "(.+)" deleted\.$/, '角色“$1”已删除。'],
    [/^Day (\d+) of every month$/, '每月 $1 日'],
    [/^Draft cached locally · (\d+) min ago$/, '草稿已本地缓存 · $1 分钟前'],
    [/^([+\-−]?\d+(?:\.\d+)?%) vs prev$/, '较上期 $1'],
    [/^(\d+) Entr(?:y|ies)$/, '$1 条记录'],
    [/^([\d,]+) [Mm]erchants?$/, '$1 个商户'],
    [/^(\d+) Brands?$/, '$1 个品牌'],
    [/^(\d+) Active$/, '$1 个启用'],
    [/^(\d+) Groups? · (\d+) Menus?$/, '$1 个分组 · $2 个菜单'],
    [/^(\d+) Menus?$/, '$1 个菜单'],
    [/^(\d+) rows? ready · total ([A-Z]{3}) (-?[\d,]+\.\d{2})\.$/, '已就绪 $1 行 · 合计 $2 $3。'],
    [/^(.+) \(([^()]*)\): amount exceeds balance (-?[\d,]+\.\d{2})$/, '$1（$2）：金额超过余额 $3'],
    [/^(.+): [Mm]issing settlement id$/, '$1：缺少结算 ID'],
    [/^(.+): Request failed$/, '$1：请求失败'],
    [/^Recording (\d+) repayments?\.\.\.$/, '正在记录 $1 笔还款...'],
    [/^Recorded ([A-Z]{3}) (-?[\d,]+\.\d{2}) across (\d+) rows?\.$/, '已记录 $1 $2，共 $3 行。'],
    [/^Void the remaining balance for (.+) \(([^()]*)\)\? This writes the balance off as free\/waived\.$/, function(m,d){ return '作废 '+(known(d,m[1])||m[1])+'（'+m[2]+'）的剩余余额？该余额将作豁免核销。'; }],
    [/^Void the remaining balance on (\d+) selected repayment records\?$/, '作废所选 $1 条还款记录的剩余余额？'],
    [/^Voiding (\d+) balances?\.\.\.$/, '正在作废 $1 笔余额...'],
    [/^(\d+) outstanding balances voided\.$/, '已作废 $1 笔未结余额。'],
    [/^Merchant #(\S+)$/, '商户 #$1'],
    [/^Merchant \(([^)]*)\)$/, '商户（$1）'],
    [/^([+\-−]?[\d,]+(?:\.\d+)?)% of turnover$/, '占流水 $1%'],
    [/^([+\-−]?[\d,]+(?:\.\d+)?) turnover$/, '流水 $1'],
    [/^(-?[\d,]+(?:\.\d+)?%) of valid bet$/, '占有效投注 $1'],
    [/^(-?[\d,]+(?:\.\d+)?%) of bet$/, '占投注 $1'],
    [/^([\d,]+) bets?$/, '$1 笔投注'],
    [/^Turnover & settlement · ([\d,]+) providers? · ready for Excel$/, '流水与结算 · $1 个供应商 · 可导出 Excel'],
    [/^Turnover & settlement · ([\d,]+) merchants? · ready for Excel$/, '流水与结算 · $1 个商户 · 可导出 Excel'],
    [/^Collection received · (.+?) · Ref (.+)$/, '已收款 · $1 · 参考号 $2'],
    [/^Collection received · (.+)$/, '已收款 · $1'],
    [/^Payment made · (.+?) · Ref (.+)$/, '已付款 · $1 · 参考号 $2'],
    [/^Payment made · (.+)$/, '已付款 · $1'],
    [/^Outstanding balance:\s*([A-Z]{2,5})\s+(.+)$/, '未结余额：$1 $2'],
    [/^Editing (.+)\.$/, '正在编辑 $1。'],
    [/^To Collect ([A-Z]{3}) (.+)$/, '待收 $1 $2'],
    [/^To Pay ([A-Z]{3}) (.+)$/, '待付 $1 $2'],
    [/^Provider ([A-Z0-9_\-]+)$/, '供应商 $1'],
    [/^Reference: (.+)$/, '参考号：$1'],
    [/^Boss\/Main account · all brands · (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/, 'Boss/主账户 · 所有品牌 · $1 至 $2'],
    [/^Boss\/Main account · (.+) · (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/, 'Boss/主账户 · $1 · $2 至 $3'],
    [/^Delete menu "([\s\S]+?)"\?\n\nThis permanently removes the menu record and its role\/menu permission assignments\.$/, '删除菜单“$1”？\n\n此操作将永久删除该菜单记录及其角色/菜单权限分配。'],
    [/^Delete group "([\s\S]+?)"\?\n\n(\d+) menu items? currently use this group\. They will become Top-level after delete \(or may need re-assignment\)\.$/, '删除分组“$1”？\n\n当前有 $2 个菜单项使用此分组。删除后它们将变为顶级菜单（可能需要重新分配）。'],
    [/^Delete group "(.+)"\?$/, '删除分组“$1”？'],
    [/^Commission #(\d+)$/, '佣金 #$1'],
    [/^Withdrawal request #(\d+)$/, '提现申请 #$1'],
    [/^Declined withdrawal #(\d+)$/, '已拒绝提现 #$1'],
    [/^Withdrawal payment #(\d+)$/, '提现付款 #$1'],
    [/^Commission correction #(\d+)$/, '佣金更正 #$1'],
    [/^MERCHANT · ([A-Z]{3})$/, '商户 · $1'],
    [/^(.+ — .+) \(AGENT\)$/, '$1（代理）'],
    [/^(.+ — .+) \(MERCHANT · ([A-Z]{3})\)$/, '$1（商户 · $2）'],
    [/^(.+ — .+) \(MERCHANT\)$/, '$1（商户）'],
    [/^Edit generation (\d+) rate$/, '编辑第 $1 代比例'],
    [/^Remove generation (\d+) rate$/, '移除第 $1 代比例'],
    [/^Generation (\d+) set to ([\d.]+)%\. Press Save commission rates to apply it\.$/, '第 $1 代已设为 $2%。请点击“保存佣金比例”以生效。'],
    [/^Merchant source: Boss \(all active brands\) · (\d+) of (\d+) available$/, '商户来源：Boss（所有启用品牌）· 可用 $1 / $2'],
    [/^Merchant source: Current brand only · (\d+) of (\d+) available$/, '商户来源：仅当前品牌 · 可用 $1 / $2'],
    [/^Merchant discovery check unavailable: (.+)$/, '商户来源检测不可用：$1'],
    [/^Request failed: (\d+)$/, '请求失败：$1'],
    [/^View (.+) transactions$/, '查看 $1 交易'],
    [/^View (.+) detail$/, '查看 $1 明细'],
    /* Check-in Activity (check-in-activity.js): day headers, cell labels, points, summary line. */
    /* Promotion form: provider cards ("391 games") and its data-check errors. */
    [/^([\d,]+) games?$/, '$1 个游戏'],
    [/^([\d,]+) Accounts?$/, '$1 个账户'],
    [/^([\d,]+) (?:rules?|Rules)$/, '$1 条规则'],
    [/^Reset remaining promotion turnover and rollover for ([\d,]+) member\(s\)\. Actual bet history and balances will be kept\. Enter reason \(required\):$/, '重置 $1 位会员剩余的优惠流水和 Rollover。实际投注记录和余额会保留。请输入原因（必填）：'],
    [/^Reset turnover and rollover for ([\d,]+) member\(s\) in brand #(\d+)\?$/, '确定重置品牌 #$2 的 $1 位会员的流水和 Rollover？'],
    [/^Delete "(.+)"\? Members will no longer see it\. This cannot be undone\.$/, '删除“$1”？会员将不再看到这则公告，且无法撤销。'],
    [/^Publish to all members of brand #(\d+)\?$/, '发布给品牌 #$1 的所有会员？'],
    [/^Publish to ([\d,]+) selected members of brand #(\d+)\?$/, '发布给品牌 #$2 的 $1 位已选会员？'],
    [/^Waive remaining turnover and rollover for ([\d,]+) selected members of brand #(\d+)\?$/, '为品牌 #$2 的 $1 位已选会员免除剩余流水和 Rollover？'],
    [/^Waive remaining turnover only for ([\d,]+) selected members of brand #(\d+)\?$/, '只为品牌 #$2 的 $1 位已选会员免除剩余流水？'],
    /* Frontend Display: SMS registration credit line. */
    [/^Available SMS credit: ([\d,]+) — top up required\. Existing verification policy is retained\.$/, '可用短信额度：$1 — 需要充值。现有验证设置保持不变。'],
    [/^Available SMS credit: ([\d,]+)$/, '可用短信额度：$1'],
    /* VIP EXP log references (LOGIN-<member>-<day>, DEPOSIT-<deposit ref>, FIRST-DEPOSIT-<member>, REGISTRATION-<member>). */
    [/^LOGIN-(\d+)-(\d{4}-\d{2}-\d{2})$/, '每日登录-$1-$2'],
    [/^FIRST-DEPOSIT-(\d+)$/, '首次存款-$1'],
    [/^DEPOSIT-(DP-\d+)$/, '存款-$1'],
    [/^REGISTRATION-(\d+)$/, '注册-$1'],
    /* VIP EXP log remarks written by the backend. */
    [/^First approved deposit VIP EXP \((.+)\)$/, '首次存款审批通过 VIP 经验值（$1）'],
    [/^EXP from approved deposit \((.+)\)$/, '存款审批通过获得的经验值（$1）'],
    /* Rebate schedule summary (rebate-management.js): "Daily 00:01 · Weekly Mon 00:15 · Monthly day 1 00:20 · <zone>". */
    [/^(Daily \S+|Daily off) · (Weekly \S+ \S+|Weekly off) · (Monthly day \d+ \S+|Monthly off) · (.+)$/, function(m,d){
      var WD={Mon:'一',Tue:'二',Wed:'三',Thu:'四',Fri:'五',Sat:'六',Sun:'日'};
      var day=/^Daily off$/.test(m[1])?(known(d,'Daily off')||m[1]):(known(d,'Daily')||'Daily')+' '+m[1].slice(6);
      var wk=/^Weekly off$/.test(m[2])?(known(d,'Weekly off')||m[2]):(function(p){ return WD[p[1]]?(known(d,'Weekly')||'Weekly')+WD[p[1]]+' '+p[2]:(known(d,'Weekly')||'Weekly')+' '+p[1]+' '+p[2]; })(m[2].split(' '));
      var mo=/^Monthly off$/.test(m[3])?(known(d,'Monthly off')||m[3]):(function(p){ return (known(d,'Monthly day')||'Monthly day')+' '+p[2]+' 日 '+p[3]; })(m[3].split(' '));
      return day+' · '+wk+' · '+mo+' · '+(ZONE_CN[m[4]]?ZONE_CN[m[4]]+'时间':m[4]); }],
    [/^Automatic settlement off · (.+)$/, function(m,d){ return (known(d,'Automatic settlement off')||'Automatic settlement off')+' · '+(ZONE_CN[m[1]]?ZONE_CN[m[1]]+'时间':m[1]); }],
    /* Rebate schedule worker results (backend text in the Last run line). */
    [/^(Settled|Finalized) (daily|weekly|monthly) rebate (?:for )?(\S+) to (\S+)$/i, function(m){ return '已'+(/^settled$/i.test(m[1])?'结算':'确认')+' '+m[3]+' 至 '+m[4]+' 的'+{daily:'每日',weekly:'每周',monthly:'每月'}[m[2].toLowerCase()]+'返水'; }],
    [/^(Settled|Finalized) (daily|weekly|monthly) rebate (?:for )?(\S+)$/i, function(m){ return '已'+(/^settled$/i.test(m[1])?'结算':'确认')+' '+m[3]+' 的'+{daily:'每日',weekly:'每周',monthly:'每月'}[m[2].toLowerCase()]+'返水'; }],
    [/^([\d,]+) selected \(maximum ([\d,]+)\)$/, '已选 $1 个（最多 $2 个）'],
    [/^([\d,]+) records on this page\. Exact order confirmation required\.$/, '本页 $1 条记录。需要确认准确的订单。'],
    [/^([\d,]+) records on this page\. ROOT direct recovery enabled\.$/, '本页 $1 条记录。已启用 ROOT 直接恢复。'],
    [/^Admin \/ Merchant (\S+) · ([\d,]+)\/([\d,]+) custom sounds\.$/, '管理员 / 商户 $1 · 自定义声音 $2/$3。'],
    [/^Brand (\d+) only · Changes are drafts until Save Section\.$/, '仅限品牌 $1 · 保存区块前的修改都是草稿。'],
    [/^Latest API data is missing (.+)$/, '缺少最新的接口数据：$1'],
    [/^Unsupported database value for ([^:]+): (.+)$/, '$1 的数据库值不受支持：$2'],
    [/^Exact promotion detail is missing database fields: (.+)$/, '优惠活动详情缺少数据库字段：$1'],
    [/^Day (\d+)$/, '第 $1 天'],
    [/^Day (\d+) minimum deposit$/, '第 $1 天最低充值'],
    [/^Day (\d+) reward$/, '第 $1 天奖励'],
    [/^(-?[\d,]+(?:\.\d+)?) Points?$/, '$1 积分'],
    [/^Campaign #(\d+)$/, '活动 #$1'],
    [/^· (\d+) days · (.+)$/, function(m,d){ return '· '+m[1]+' 天 · '+(known(d,m[2])||m[2]); }],
    [/^Current merchant #(\S+) · Accounting currency: (.+)$/, '当前商户 #$1 · 记账币种：$2'],
    [/^Original deposit evidence for record #(\d+)$/, '记录 #$1 的原始充值凭证'],
    [/^Deposit #(\d+) · (.+)$/, '充值 #$1 · $2'],
    [/^Remove the last (\d+) day settings\?$/, '删除最后 $1 天的设定？'],
    [/^Enter valid ([A-Z]{2,5}) amounts; each minimum deposit must be greater than zero\.$/, '请输入有效的 $1 金额；每天的最低充值必须大于零。'],
    [/^Confirm you independently reconciled every original deposit with the bank\/payment provider and verified there is no refund or chargeback\. Approve ([A-Z]{2,5}) (\S+) to member #(\d+)\?$/, '请确认已逐笔与银行/支付商核对原始充值，且没有退款或拒付。批准向会员 #$3 发放 $1 $2？'],
    /* Wallet API errors with numbers in them (MemberWalletService). */
    [/^Provider reconciliation reserve (\S+) is protected\. Maximum manual debit currently available is (\S+)\. Resolve the provider journal to release the reserve\.$/, '供应商对账预留金额 $1 已受保护，目前最多可手动扣款 $2。请先处理供应商流水，才能释放预留金额。'],
    [/^Selected casino bank only has (\S+) (\S+) available Bank Usage, insufficient for (\S+) (\S+)$/, '所选平台银行只有 $1 $2 可用银行额度，不足以支付 $3 $4'],
    [/^Insufficient balance for member (.+)$/, '会员 $1 余额不足'],
    [/^Insufficient balance at Excel row (\d+) for (.+)$/, 'Excel 第 $1 行的 $2 余额不足'],
    [/^Unsupported wallet adjustment type: (.+)$/, '不支持的钱包调整类型：$1'],
    [/^(Approval|Rejection) reason \(required\):$/, function(m){ return (m[1]==='Approval'?'批准':'拒绝')+'原因（必填）：'; }]
  ];
  var TIER_CN={bronze:'青铜',silver:'白银',gold:'黄金',platinum:'铂金',diamond:'钻石',normal:'普通',vip:'VIP'};
  var ZONE_CN={'Asia/Kuala_Lumpur':'吉隆坡','Asia/Singapore':'新加坡','Asia/Manila':'马尼拉','Asia/Hong_Kong':'香港','Asia/Bangkok':'曼谷','Asia/Jakarta':'雅加达','Asia/Shanghai':'北京','UTC':'UTC'};
  var MONTH_NO={Jan:1,Feb:2,Mar:3,Apr:4,May:5,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12};
  var MON='(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
  var DATE_TOKEN=new RegExp('\\b(\\d{1,2})\\s+'+MON+'(?:\\s+(\\d{4}))?\\b|\\b'+MON+'(?:\\s+(\\d{4}))?\\b','g');
  /* A bare month ("Dec" in a month grid) reads 十二月, the style the dictionary already uses for
     the full names ("May" is shared by both and maps to 五月); with a day or a year it is digits. */
  var MONTH_CN=['','一月','二月','三月','四月','五月','六月','七月','八月','九月','十月','十一月','十二月'];
  function zhDates(s){
    return s.replace(DATE_TOKEN,function(all,d,m,y,m2,y2){
      if(m) return (y?y+'年':'')+MONTH_NO[m]+'月'+Number(d)+'日';
      return y2?y2+'年'+MONTH_NO[m2]+'月':MONTH_CN[MONTH_NO[m2]];
    });
  }
  function datesOnly(s){
    DATE_TOKEN.lastIndex=0;
    if(!DATE_TOKEN.test(s)) return false;
    DATE_TOKEN.lastIndex=0;
    return !/[A-Za-z]/.test(s.replace(DATE_TOKEN,''));
  }
  function skip(el){return !el || el.closest('[data-main-i18n-skip],script,style,code,pre,textarea,[contenteditable="true"]');}
  /* Loop guard. Another script that watches an element and writes its English text back whenever
     it changes (bo-account-chip.js watchRole did) bounces that element with our observer: both
     callbacks are microtasks, so the chain never yields and the whole tab hangs. That script may
     write with textContent=, which makes a NEW text node each time, so the count is kept per
     element (the text node's parent, or the element whose attribute we write), not per node.
     A real page writes one element a handful of times per task; a runaway chain writes it
     thousands of times. Past WRITE_LIMIT before the next task, the node is yielded: we keep the
     other script's text, stop writing, and the chain ends. The count resets on the next
     macrotask, which a runaway chain never reaches. A yielded node stays the other script's
     until the application writes a different value into it, so the settle/refresh passes do not
     restart the fight on every task. */
  var WRITE_LIMIT=50, writes=new Map(), writesReset=false;
  var yieldedText=new WeakSet(), yieldedAttrs=new WeakMap();
  function overLimit(el){
    var c=(writes.get(el)||0)+1; writes.set(el,c);
    if(!writesReset){writesReset=true;setTimeout(function(){writes.clear();writesReset=false;},0);}
    return c>WRITE_LIMIT;
  }
  /* Backend action codes ("PROVIDER_UPDATED" shown as "PROVIDER UPDATED") come from a list the
     frontend does not own, so a new code would stay English. Inside an element marked
     [data-i18n-code] (and only there - provider names such as JILI are all-caps too), a text the
     dictionary does not know is rendered word by word: noun + past participle reads the same way
     round in Chinese (币种配置已更新). A word not in the list stays English. */
  var CODE_WORDS={
    provider:'供应商',providers:'供应商',currency:'币种',profile:'配置',settlement:'结算',settlements:'结算',
    payment:'付款',payout:'付款',ledger:'账本',cost:'成本',rate:'费率',status:'状态',balance:'余额',
    carry:'结转',forward:'',credential:'凭据',credentials:'凭据',config:'配置',configuration:'配置',
    game:'游戏',games:'游戏',merchant:'商户',brand:'品牌',api:'接口',endpoint:'端点',key:'密钥',
    wallet:'钱包',adjustment:'调整',month:'月份',record:'记录',entry:'条目',invoice:'账单',due:'应付',
    collection:'收款',collect:'收款',pay:'付款',share:'分成',commission:'佣金',integration:'对接',
    create:'创建',update:'更新',delete:'删除',created:'已创建',updated:'已更新',deleted:'已删除',
    removed:'已移除',added:'已添加',enabled:'已启用',disabled:'已停用',activated:'已启用',
    deactivated:'已停用',approved:'已批准',rejected:'已拒绝',settled:'已结算',paid:'已付款',
    recorded:'已记录',adjusted:'已调整',reversed:'已冲正',carried:'已结转',synced:'已同步',
    imported:'已导入',exported:'已导出',reset:'已重置',changed:'已更改',failed:'失败',
    /* Log tables (VIP reward / EXP, wallet ledger, operation logs, provider API calls, rebate). */
    upgrade:'升级',bonus:'红利',daily:'每日',weekly:'每周',monthly:'每月',birthday:'生日',step:'阶梯',
    rebate:'返水',first:'首次',deposit:'存款',login:'登录',valid:'有效',bet:'投注',registration:'注册',
    register:'注册',manual:'手动',promotion:'优惠',promo:'优惠',admin:'管理员',withdraw:'提款',
    withdrawal:'提款',bulk:'批量',referral:'推荐',reward:'奖励',transfer:'转账',topup:'充值',
    credit:'入账',correction:'更正',player:'玩家',list:'列表',get:'获取',pull:'拉取',log:'日志',
    approve:'批准',reject:'拒绝',adjust:'调整',member:'会员',user:'用户',rule:'规则',display:'显示',
    security:'安全',setting:'设置',settings:'设置',view:'查看',frontend:'前台',category:'分类',
    approval:'审批',operation:'操作',only:'仅',higher:'较高',vip:'VIP',extra:'额外',unknown:'未知',
    fishing:'捕鱼',lottery:'彩票',arcade:'街机',egame:'电子游戏',result:'结果',launch:'启动',
    maintenance:'保级',level:'等级',to:'至',win:'赢',lose:'输',refund:'退款',rollback:'回滚',
    cancel:'取消',claim:'领取',locked:'已锁定',calculated:'已计算',available:'可用',credited:'已入账',
    cancelled:'已取消',canceled:'已取消',completed:'已完成',pending:'待处理',done:'已完成',
    settle:'结算',skipped:'已跳过',forfeited:'已没收',success:'成功',casino:'娱乐场'
  };
  function codeWords(text){
    var trim=String(text).trim();
    /* A code some pages print in Title Case ("Update Admin", Main security) is taken only when
       every word is known, so a short English phrase is never half translated. */
    if(!/^[A-Z][A-Z0-9_ ]*$/.test(trim)){
      if(!/^[A-Z][a-z0-9]*( [A-Z][a-z0-9]*){0,4}$/.test(trim)) return text;
      if(!trim.split(' ').every(function(w){ return CODE_WORDS[w.toLowerCase()]!=null; })) return text;
    }
    var out='', hit=false;
    trim.split(/[\s_]+/).forEach(function(w){
      var zh=CODE_WORDS[w.toLowerCase()];
      if(zh!=null){ out+=zh; hit=true; }
      else out+=(out?' ':'')+w+' ';
    });
    return hit ? String(text).replace(trim,out.trim()) : text;
  }
  /* The rounded dropdown (reports.js) draws its button and menu items next to the <select>, inside
     .rounded-select-wrap, so a select marked [data-i18n-code] marks its drawn copy too. */
  function inCodeZone(p){
    if(p.closest('[data-i18n-code]')) return true;
    var w=p.closest('.rounded-select-wrap');
    return !!(w && w.querySelector(':scope > select[data-i18n-code]'));
  }
  function textNode(n){
    var p=n.parentElement;if(skip(p))return;
    var current=n.nodeValue;
    if(!originalText.has(n)) originalText.set(n,current);
    else if(yieldedText.has(n)){
      if(current===originalText.get(n)) return;
      yieldedText.delete(n); originalText.set(n,current);
    }
    else {
      var lastRendered=renderedText.get(n);
      /* Only adopt a changed value when it came from the application. A value that
         equals our own last render must never become the new source language text.
         This is what makes zh-CN -> English switch immediately without a reload. */
      if(lastRendered!==undefined && current!==lastRendered) originalText.set(n,current);
    }
    var base=originalText.get(n), next=lang()===DEFAULT_LANG?base:translated(base);
    if(next===base && lang()!==DEFAULT_LANG && inCodeZone(p)) next=codeWords(base);
    if(current!==next){
      if(overLimit(p)){originalText.set(n,current);yieldedText.add(n);renderedText.set(n,current);return;}
      n.nodeValue=next;
    }
    renderedText.set(n,next);
  }
  /* data-tip: hover tooltips drawn by CSS content:attr(data-tip) on the Main action icons. */
  /* data-placeholder: the hint a rich editor (contenteditable) draws with CSS content:attr(data-placeholder). */
  var attrs=['placeholder','title','aria-label','data-tip','data-placeholder'];
  function element(el){
    /* A textarea's text is what the user typed and stays untouched (textNode skips it), but its
       own placeholder/title is UI copy - so the textarea itself is not a reason to skip here. */
    if(!el || el.closest('[data-main-i18n-skip],script,style,code,pre'))return;
    /* Inside an editor everything is the user's content. The editor element itself keeps one piece of UI
       copy - its data-placeholder hint - so that attribute alone is translated there. */
    var editor=el.closest('[contenteditable="true"]');
    if(editor && editor!==el)return;
    (editor?['data-placeholder']:attrs).forEach(function(a){
      if(!el.hasAttribute(a))return;
      var rec=originalAttrs.get(el)||{}, renderedRec=renderedAttrs.get(el)||{};
      var current=el.getAttribute(a);
      var gaveUp=yieldedAttrs.get(el);
      if(!(a in rec)) rec[a]=current;
      else if(gaveUp && gaveUp[a]){
        if(current===rec[a]) return;
        delete gaveUp[a]; rec[a]=current;
      }
      else if((a in renderedRec) && current!==renderedRec[a]) rec[a]=current;
      originalAttrs.set(el,rec);
      var next=lang()===DEFAULT_LANG?rec[a]:translated(rec[a]);
      if(current!==next){
        if(overLimit(el)){
          if(!gaveUp){gaveUp={};yieldedAttrs.set(el,gaveUp);}
          gaveUp[a]=true; rec[a]=current; renderedRec[a]=current; renderedAttrs.set(el,renderedRec); return;
        }
        el.setAttribute(a,next);
      }
      renderedRec[a]=next;
      renderedAttrs.set(el,renderedRec);
    });
  }
  /* Nothing to restore until the page has shown a translation once: an English-only session
     skips every walk. That matters on BO pages, whose 1-second notification polling and table
     redraws would otherwise cost a whole-body walk per mutation batch for no visible change. */
  var everTranslated=false;
  function idle(){ return lang()===DEFAULT_LANG && !everTranslated; }
  /* The English text an element was authored with, even while it shows Chinese. Same text as
     bo-ui-standard's visibleText() (icons, spinners and badges left out), so code that decides
     something from a label - button kind there - keeps working in either language. */
  function sourceText(el){
    if(!el) return '';
    var text='';
    (function each(node){
      for(var n=node.firstChild;n;n=n.nextSibling){
        if(n.nodeType===3){
          var r=renderedText.get(n);
          text+=(r!==undefined && n.nodeValue===r && originalText.has(n)) ? originalText.get(n) : n.nodeValue;
          continue;
        }
        if(n.nodeType!==1) continue;
        if(n.matches && n.matches('i,svg,img,.spinner,.badge')) continue;
        each(n);
      }
    })(el);
    return String(text||el.value||'').replace(/\s+/g,' ').trim();
  }
  /* <title> lives in <head>, outside the observed body. Keep the page's own (English) title and
     paint the translation: whole title first, else each " · " / " | " / " - " segment. A title the
     page sets later (document.title=...) differs from our last render and becomes the new source. */
  var titleSource=null, titleRendered=null;
  function pageTitle(){
    var cur=document.title;
    if(titleSource===null || cur!==titleRendered) titleSource=cur;
    var next=titleSource;
    if(lang()!==DEFAULT_LANG && titleSource){
      next=translated(titleSource);
      if(next===titleSource) next=titleSource.split(/(\s+[·|\-–]\s+)/).map(function(p,i){return i%2?p:translated(p);}).join('');
    }
    if(cur!==next) document.title=next;
    titleRendered=next;
  }
  function walk(root){
    if(!root || busy)return;
    if(idle()){ document.documentElement.lang='en'; return; }
    if(lang()!==DEFAULT_LANG) everTranslated=true;
    busy=true;
    /* Temporarily stop observing while we write translated text. Otherwise every
       translation write creates another observer batch; on pages whose controllers
       also repaint the shell this can become a translate/render feedback loop. */
    var reconnect=!!observer;
    if(reconnect) observer.disconnect();
    try{
      if(root.nodeType===3) textNode(root);
      else if(root.nodeType===1 || root.nodeType===9){
        if(root.nodeType===1) element(root);
        var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT),n;
        while((n=w.nextNode())) n.nodeType===3?textNode(n):element(n);
      }
      document.documentElement.lang=lang()==='zh-CN'?'zh-CN':'en';
      pageTitle();
    } finally {
      busy=false;
      if(reconnect && document.body) observer.observe(document.body,OBSERVER_OPTIONS);
    }
  }
  function closeMenus(except){document.querySelectorAll('.main-language-menu.is-open').forEach(function(x){if(x!==except)x.classList.remove('is-open');});}
  /* The dark-mode switch shares the sidebar row. The real #boThemeToggle is moved, not copied:
     bo-theme.js (and main-dashboard.js) flip the theme from ONE delegated document listener that
     matches the id, and applyTheme() updates whichever #boThemeToggle getElementById finds, so
     there must be exactly one. A SPA swap brings a fresh copy in the cloned header; that copy is
     dropped while the row keeps its own. Nothing re-adds a missing toggle (bo-topbar.js fills an
     empty header once), so this settles after one pass. */
  function adoptTheme(wrap){
    var toggles=document.querySelectorAll('#boThemeToggle'), inRow=null, moved=false, i, t;
    for(i=0;i<toggles.length;i++){ t=toggles[i]; if(wrap.contains(t)){ if(inRow) t.remove(); else inRow=t; } }
    for(i=0;i<toggles.length;i++){
      t=toggles[i]; if(!t.isConnected || wrap.contains(t)) continue;
      if(inRow){ t.remove(); continue; }
      wrap.appendChild(t); inRow=t; moved=true;
    }
    /* Re-sync the icon / aria state on the button that is now the one getElementById returns. */
    if(moved && window.BO_THEME && typeof window.BO_THEME.applyTheme==='function') window.BO_THEME.applyTheme(window.BO_THEME.currentTheme());
  }
  function mount(){
    /* A switcher that is in the page but was not built by this code is a clone (the BO
       topbar is cloned on SPA swaps): it looks right but has no listeners, so rebuild it.
       Expando properties are not copied by cloneNode, which is what makes this a reliable test. */
    /* Shell pages (BO, Main, Agent) carry the switcher in the sidebar, as a row right above the
       Logout footer; the three sidebars all end in .bo-sidebar-account-footer. Pages without a
       sidebar (login.html, agent-login.html) keep the corner slot next to the theme toggle.
       The sidebar footer is often built after this script first runs (auth.js renderSidebar,
       agent-portal.js), so a switcher already placed in the topbar moves once it appears. */
    var foot=document.querySelector('.report-sidebar .bo-sidebar-account-footer');
    /* The collapsed rail docks an account card right above the footer, and its owners insist on
       being the footer's previous sibling (bo-account-chip.js and agent-portal.js .bo-rail-account,
       main-sidebar-account.js .main-side-account). The switcher therefore goes above that run, never
       inside it: claiming the same slot made each side move the other back forever (tab hang). */
    var anchor=foot;
    while(anchor && anchor.previousElementSibling && anchor.previousElementSibling.matches('.bo-rail-account,.main-side-account')) anchor=anchor.previousElementSibling;
    var all=document.querySelectorAll('#mainLanguageSwitcher'), keep=null;
    for(var k=0;k<all.length;k++){
      var el=all[k];
      if(!keep && el.__boI18nBound && (foot ? el.nextElementSibling===anchor : !el.classList.contains('is-sidebar'))) keep=el; else el.remove();
    }
    if(keep){ if(foot) adoptTheme(keep); return; }
    var wrap=document.createElement('div');wrap.id='mainLanguageSwitcher';wrap.setAttribute('data-main-i18n-skip','1');
    var items='<div class="main-language-menu" role="menu"><button type="button" data-lang="en" role="menuitem">English</button><button type="button" data-lang="zh-CN" role="menuitem">简体中文</button></div>';
    if(foot){
      wrap.className='main-language-switcher is-sidebar';
      wrap.innerHTML='<button type="button" class="main-language-btn" aria-haspopup="true" aria-expanded="false" title="Change language" aria-label="Change language"><i class="bi bi-translate" aria-hidden="true"></i><span class="main-language-current"></span><i class="bi bi-chevron-up main-language-caret" aria-hidden="true"></i></button>'+items;
      anchor.parentNode.insertBefore(wrap,anchor);
      adoptTheme(wrap);
    }else{
      /* [data-main-i18n-mount] is a header-less host (login.html's corner slot next to the theme toggle).
         Last resort: the .report-actions block that holds the theme toggle, wherever the page put it. */
      var themeBtn=document.getElementById('boThemeToggle');
      var actions=document.querySelector('.report-topbar .report-actions')||document.querySelector('[data-main-i18n-mount]')||(themeBtn&&themeBtn.closest('.report-actions')); if(!actions)return;
      var theme=actions.querySelector('#boThemeToggle,.bo-theme-btn');
      wrap.className='main-language-switcher';
      wrap.innerHTML='<button type="button" class="bo-theme-btn main-language-btn" aria-haspopup="true" aria-expanded="false" title="Change language" aria-label="Change language"><i class="bi bi-translate" aria-hidden="true"></i></button>'+items;
      if(theme && theme.nextSibling) actions.insertBefore(wrap,theme.nextSibling); else if(theme) actions.appendChild(wrap); else actions.insertBefore(wrap,actions.firstChild);
    }
    var btn=wrap.querySelector('.main-language-btn'), menu=wrap.querySelector('.main-language-menu'), current=wrap.querySelector('.main-language-current');
    function sync(){menu.querySelectorAll('[data-lang]').forEach(function(x){x.classList.toggle('active',x.dataset.lang===lang());});var t=lang()==='zh-CN'?'切换语言':'Change language';btn.title=t;btn.setAttribute('aria-label',t);if(current)current.textContent=supported[lang()]||supported[DEFAULT_LANG];}
    /* In the sidebar the menu is a fixed popover: the rail and the Agent portal's footer wrapper
       clip overflow, so an absolute menu above the row was cut off there (and on the 72px collapsed
       rail it is wider than the rail). Expanded: right above the row, same width. Collapsed: beside
       the icon. */
    function place(){
      var s=menu.style;
      if(!wrap.classList.contains('is-sidebar')){ s.position=s.left=s.right=s.top=s.bottom=s.width=''; return; }
      var r=btn.getBoundingClientRect();
      s.position='fixed';s.right='auto';s.top='auto';
      if(document.body.classList.contains('sidebar-mini')){
        s.left=Math.round(r.right+8)+'px';s.width='';s.bottom=Math.max(8,Math.round(window.innerHeight-r.bottom))+'px';
      }else{
        s.left=Math.round(r.left)+'px';s.width=Math.round(r.width)+'px';s.bottom=Math.round(window.innerHeight-r.top+4)+'px';
      }
    }
    btn.addEventListener('click',function(e){e.stopPropagation();var open=!menu.classList.contains('is-open');closeMenus(menu);if(open)place();menu.classList.toggle('is-open',open);btn.setAttribute('aria-expanded',open?'true':'false');});
    menu.addEventListener('click',function(e){var x=e.target.closest('[data-lang]');if(!x)return;try{localStorage.setItem(STORAGE_KEY,x.dataset.lang);}catch(err){} sync();menu.classList.remove('is-open');btn.setAttribute('aria-expanded','false');walk(document.body);});
    /* One slot, not one listener per entry: the router replaces the header on every swap, so
       mount() builds a new switcher and used to add another document click handler while the
       previous one (holding the previous switcher) stayed on `document` forever. Measured on
       the Main provider pages: +1 click handler per entry. The window slot also covers a fresh
       EXECUTION of this file, where this closure's variable would be a different one. */
    if(window.__boMainI18nOutsideClick) document.removeEventListener('click',window.__boMainI18nOutsideClick);
    window.__boMainI18nOutsideClick=function(){menu.classList.remove('is-open');btn.setAttribute('aria-expanded','false');};
    document.addEventListener('click',window.__boMainI18nOutsideClick); sync();
    wrap.__boI18nBound=true;
  }
  var refreshTimer=null;
  function settleRefresh(){
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(function(){ if(!busy){mount();walk(document.body);} },0);
  }
  function start(){
    mount();walk(document.body);
    /* The router replays DOMContentLoaded for the target page's own scripts, so start() runs on
       every entry into one of the 40 pages that load this file - and the previous observer kept
       observing document.body (which survives a swap) for the rest of the session. Disconnect it
       first; the window slot also covers a fresh execution of this file, whose module variable
       would otherwise be a new one. */
    if(window.__boMainI18nObserver){try{window.__boMainI18nObserver.disconnect();}catch(e){}}
    observer=new MutationObserver(function(ms){
      if(busy){settleRefresh();return;}
      if(idle()){mount();return;}
      ms.forEach(function(m){
        if(m.type==='characterData') textNode(m.target);
        else if(m.type==='attributes') element(m.target);
        m.addedNodes.forEach(function(n){if(n.nodeType===1||n.nodeType===3)walk(n);});
      });
      mount();
      /* BO tables/pagination can redraw their footer again at the end of the same
         render cycle. Re-run once after that cycle so English cannot win the race. */
      settleRefresh();
    });
    observer.observe(document.body,OBSERVER_OPTIONS);
    window.__boMainI18nObserver=observer;
    /* Some page controllers render after DOMContentLoaded without producing a stable
       footer until API/table initialization completes. These bounded passes cover
       initial load only; the MutationObserver handles subsequent redraws. */
    [50,150,350,750,1500,2500].forEach(function(delay){setTimeout(function(){mount();walk(document.body);},delay);});
    window.addEventListener('load',function(){walk(document.body);setTimeout(function(){walk(document.body);},100);},{once:true});
  }
  /* translate(): the text this runtime would paint for an English source string. A script that
     re-asserts its own label (bo-account-chip.js watchRole) must accept this as "already right",
     or the two observers rewrite the node back and forth in one microtask chain and the tab hangs. */
  window.MainI18n={setLanguage:function(v){if(!supported[v])return;try{localStorage.setItem(STORAGE_KEY,v);}catch(e){}walk(document.body);},getLanguage:lang,refresh:function(){walk(document.body);},translate:function(v){return lang()===DEFAULT_LANG?v:translated(v);},sourceText:sourceText};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();

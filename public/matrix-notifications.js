/**
 * ShineMight OS Full-Matrix Notifications & Push Priming Runtime v1.0
 * (Zero-Dependency Self-Contained Vanilla JS · Shadow DOM Isolated)
 *
 * - 8 Domains x 49 Message Types (WeChat / FB / IG / Douyin / TikTok / YouTube benchmark)
 * - 100% Locale-Strict (zh / en) single, aggregated, and lockscreen-privacy copy
 * - Two-Step Push Permission Priming Modal + 7d cooldown (max 2 auto prompts)
 *   + cross-modal lock (`sm_engagement_modal_lock_v1`, 24h & per-session with matrix-rating)
 *   + platform-specific 3-step Denied Recovery Guide
 * - Strict BU-02 FinMatrix Compliance Firewall Isolation (isolated namespace + domain allowlist)
 * - Mobile-First & 120Hz Apple Dark Glassmorphism (#000000 / #121214 / #1C1C1E)
 * - Official Chinese brand names: 沙发 / 沙发 SofaYes, 沙发音乐 SofaMusic
 * - Exposes window.ShineMightNotifications
 */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__SM_MATRIX_NOTIF_INIT__) return;
  window.__SM_MATRIX_NOTIF_INIT__ = true;

  var ENGAGEMENT_LOCK_KEY = 'sm_engagement_modal_lock_v1';
  var ENGAGEMENT_SESSION_KEY = 'sm_engagement_session_id_v1';
  var DEFER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
  var CROSS_MODAL_LOCK_MS = 24 * 60 * 60 * 1000;
  var MAX_SOFT_PROMPTS = 2;
  var MAX_INBOX_ITEMS = 120;

  /* =========================================================================
   * 1. Script Tag Config Discovery & BU-02 Firewall Resolution
   * ========================================================================= */
  function resolveDefaultConsoleOrigin() {
    try {
      var host = (window.location && window.location.hostname) || '';
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
        return 'http://127.0.0.1:3001';
      }
    } catch (_) {}
    return 'https://app.sofayes.com';
  }

  function readScriptConfig() {
    var cfg = {
      projectId: 'sofayes',
      appName: '沙发 SofaYes',
      appNameEn: 'SofaYes',
      domain: (window.location && window.location.hostname) || 'sofayes.com',
      bu: 'BU-01',
      firewallZone: '',
      consoleOrigin: resolveDefaultConsoleOrigin(),
    };
    try {
      var cur = document.currentScript;
      var list = cur ? [cur] : [];
      var found = document.querySelectorAll('script[src*="matrix-notifications"]');
      for (var i = 0; i < found.length; i++) list.push(found[i]);
      for (var j = 0; j < list.length; j++) {
        var el = list[j];
        if (!el || !el.getAttribute) continue;
        var pid = el.getAttribute('data-project-id');
        var an = el.getAttribute('data-app-name');
        var ane = el.getAttribute('data-app-name-en');
        var dom = el.getAttribute('data-domain');
        var bu = el.getAttribute('data-bu');
        var fw = el.getAttribute('data-firewall-zone');
        var co = el.getAttribute('data-console-origin');
        if (pid) cfg.projectId = pid.trim();
        if (an) cfg.appName = an.trim();
        if (ane) cfg.appNameEn = ane.trim();
        if (dom) cfg.domain = dom.trim();
        if (bu) cfg.bu = bu.trim().toUpperCase();
        if (co && co.trim()) cfg.consoleOrigin = co.trim().replace(/\/+$/, '');
        if (fw && fw.trim()) {
          cfg.firewallZone = fw.trim();
          cfg.bu = 'BU-02';
        }
        if (pid) break;
      }
    } catch (_) {}
    cfg.isBu02 = Boolean(cfg.firewallZone) || cfg.bu === 'BU-02';
    return cfg;
  }

  var config = readScriptConfig();

  function buildStorageNamespace(pid, fw) {
    var safePid = String(pid || 'sofayes').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (fw && String(fw).trim()) {
      var safeFw = String(fw).toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      return 'sm_notif_cabin_' + safeFw + '_' + safePid + '_v1';
    }
    return 'sm_notif_' + safePid + '_v1';
  }

  var storageNamespace = buildStorageNamespace(config.projectId, config.firewallZone);

  function detectLocale() {
    var lang = (document.documentElement && document.documentElement.lang ? document.documentElement.lang : '')
      .trim()
      .toLowerCase();
    if (lang.indexOf('en') === 0) return 'en';
    if (lang.indexOf('zh') === 0) return 'zh';
    if (typeof navigator !== 'undefined' && navigator.language && navigator.language.toLowerCase().indexOf('en') === 0) {
      return 'en';
    }
    return 'zh';
  }

  /* =========================================================================
   * 2. Complete 8-Domain x 49-Type Taxonomy & Bilingual Copy Templates
   * ========================================================================= */
  var DOMAINS = [
    { id: 'IM_COMMUNICATION', zh: '收发与私信', en: 'Messages', color: '#10B981', defaultOn: true },
    { id: 'SOCIAL_INTERACTION', zh: '社交互动', en: 'Social', color: '#F43F5E', defaultOn: true },
    { id: 'CREATOR_SUBSCRIPTION', zh: '创作订阅', en: 'Creators', color: '#8B5CF6', defaultOn: true },
    { id: 'COMMERCE_LOCALLIFE', zh: '订单生活', en: 'Orders', color: '#F59E0B', defaultOn: true },
    { id: 'FINANCE_SECURITY_ISOLATED', zh: '金控安全', en: 'Security', color: '#FBBF24', defaultOn: true, bu02Only: true },
    { id: 'AI_AGENT_WORKFLOW', zh: 'AI 与算力', en: 'AI Ops', color: '#0EA5E9', defaultOn: true },
    { id: 'SYSTEM_GOVERNANCE', zh: '系统合规', en: 'System', color: '#3B82F6', defaultOn: true },
    { id: 'GROWTH_DIGEST', zh: '精选摘要', en: 'Digest', color: '#A1A1AA', defaultOn: false },
  ];

  var BU02_ALLOWED = ['FINANCE_SECURITY_ISOLATED', 'SYSTEM_GOVERNANCE'];
  var NON_BU02_ALLOWED = [
    'IM_COMMUNICATION',
    'SOCIAL_INTERACTION',
    'CREATOR_SUBSCRIPTION',
    'COMMERCE_LOCALLIFE',
    'AI_AGENT_WORKFLOW',
    'SYSTEM_GOVERNANCE',
    'GROWTH_DIGEST',
  ];

  function getAllowedDomains() {
    return config.isBu02 ? BU02_ALLOWED.slice() : NON_BU02_ALLOWED.slice();
  }

  function isDomainAllowed(domainId) {
    return getAllowedDomains().indexOf(domainId) !== -1;
  }

  // Compact spec: [domain, priority, channelsBitmask(1=banner,2=push,4=inbox,8=badge), foldAfter, windowSec, groupField, quietBypass,
  //                zhTitle, zhSingle, zhAgg, zhMask, enTitle, enSingle, enAgg, enMask]
  var RAW_SPECS = {
    'im.direct_text': ['IM_COMMUNICATION', 'P1_REALTIME', 15, 2, 120, 'conversationId', 0, '新私信', '{sender}：{preview}', '{sender} 发来 {count} 条新消息', '你收到一条新消息', 'New Message', '{sender}: {preview}', '{count} new messages from {sender}', 'You have a new message'],
    'im.direct_media': ['IM_COMMUNICATION', 'P1_REALTIME', 15, 2, 120, 'conversationId', 0, '多媒体消息', '{sender} 发来一条{mediaType}', '{sender} 发来 {count} 条图片、语音或文件', '你收到一条多媒体消息', 'New Media Message', '{sender} sent you a {mediaType}', '{sender} sent {count} media messages', 'You received a new media message'],
    'im.group_msg': ['IM_COMMUNICATION', 'P2_STANDARD', 14, 2, 300, 'groupId', 0, '群聊消息', '{groupName} · {sender}：{preview}', '{groupName} 有 {count} 条新消息', '群聊收到新消息', 'Group Message', '{groupName} · {sender}: {preview}', '{count} new messages in {groupName}', 'New group message'],
    'im.group_mention': ['IM_COMMUNICATION', 'P1_REALTIME', 15, 3, 300, 'groupId', 0, '有人 @了你', '{sender} 在「{groupName}」@了你：{preview}', '「{groupName}」中有 {count} 条 @你的消息', '有人在群聊中提到了你', 'Mentioned in Group', '{sender} mentioned you in {groupName}: {preview}', '{count} mentions for you in {groupName}', 'Someone mentioned you in a group'],
    'im.group_all': ['IM_COMMUNICATION', 'P1_REALTIME', 15, 2, 600, 'groupId', 0, '群公告 @所有人', '{sender} 在「{groupName}」@所有人：{preview}', '「{groupName}」有 {count} 条 @所有人提醒', '群聊发布了全员公告', 'Group @All Notice', '{sender} notified @All in {groupName}: {preview}', '{count} @All announcements in {groupName}', 'New @All group announcement'],
    'im.friend_request': ['IM_COMMUNICATION', 'P1_REALTIME', 15, 2, 900, '', 0, '新的好友申请', '{sender} 请求添加你为好友：{note}', '{sender} 等 {count} 人请求添加你为好友', '你收到一条好友验证申请', 'Friend Request', '{sender} sent you a friend request: {note}', '{sender} and {others} others sent friend requests', 'You have a new friend request'],
    'im.friend_accepted': ['IM_COMMUNICATION', 'P1_REALTIME', 15, 3, 900, '', 0, '好友验证通过', '{sender} 已通过你的好友申请，快来打个招呼吧', '{sender} 等 {count} 人已通过你的好友申请', '好友验证已通过', 'Friend Request Accepted', '{sender} accepted your friend request. Say hello!', '{sender} and {others} others accepted your friend requests', 'Your friend request was accepted'],
    'im.call_incoming_missed': ['IM_COMMUNICATION', 'P0_CRITICAL', 15, 0, 0, '', 1, '通话提醒', '{sender} 向你发起{callType}通话（{callStatus}）', '{sender} 等共有 {count} 条未接来电提醒', '你有一条通话提醒', 'Call Alert', '{callStatus} {callType} call from {sender}', '{count} missed calls including {sender}', 'You have a call alert'],
    'im.red_packet_transfer': ['IM_COMMUNICATION', 'P0_CRITICAL', 15, 0, 0, '', 1, '红包与转账提醒', '{sender} 发来{packetLabel}：{greeting}', '收到 {count} 条红包与转账状态更新', '你收到一条红包或转账提醒', 'Red Packet & Transfer', '{sender} sent a {packetLabel}: {greeting}', '{count} red packet & transfer updates', 'You received a red packet or transfer alert'],

    'social.like': ['SOCIAL_INTERACTION', 'P2_STANDARD', 14, 2, 600, 'targetId', 0, '新的赞', '{actor} 赞了你的作品《{targetTitle}》', '{actor} 等 {count} 人赞了你的作品《{targetTitle}》', '你的作品收到新的赞', 'New Like', '{actor} liked your post "{targetTitle}"', '{actor} and {others} others liked "{targetTitle}"', 'Someone liked your post'],
    'social.comment': ['SOCIAL_INTERACTION', 'P1_REALTIME', 15, 3, 300, 'targetId', 0, '新评论', '{actor} 评论了《{targetTitle}》：{preview}', '{actor} 等 {count} 人评论了《{targetTitle}》', '你的作品收到新评论', 'New Comment', '{actor} commented on "{targetTitle}": {preview}', '{actor} and {others} others commented on "{targetTitle}"', 'New comment on your post'],
    'social.reply': ['SOCIAL_INTERACTION', 'P1_REALTIME', 15, 3, 300, 'targetId', 0, '新回复', '{actor} 回复了你的评论：{preview}', '{actor} 等 {count} 人回复了你的评论', '你的评论收到新回复', 'New Reply', '{actor} replied to your comment: {preview}', '{actor} and {others} others replied to your comment', 'New reply to your comment'],
    'social.mention': ['SOCIAL_INTERACTION', 'P1_REALTIME', 15, 3, 600, 'targetId', 0, '提到了你', '{actor} 在《{targetTitle}》中 @了你', '{actor} 等 {count} 人在内容中 @了你', '有人在内容中 @了你', 'Mentioned You', '{actor} mentioned you in "{targetTitle}"', '{actor} and {others} others mentioned you', 'Someone mentioned you'],
    'social.repost_share': ['SOCIAL_INTERACTION', 'P2_STANDARD', 14, 2, 900, 'targetId', 0, '作品被转发', '{actor} 转发了你的作品《{targetTitle}》', '{actor} 等 {count} 人转发了《{targetTitle}》', '你的作品被转发分享', 'Post Reposted', '{actor} reposted "{targetTitle}"', '{actor} and {others} others reposted "{targetTitle}"', 'Your post was shared'],
    'social.favorite': ['SOCIAL_INTERACTION', 'P2_STANDARD', 12, 2, 900, 'targetId', 0, '作品被收藏', '{actor} 收藏了你的作品《{targetTitle}》', '{actor} 等 {count} 人收藏了《{targetTitle}》', '你的作品被加入收藏', 'Post Bookmarked', '{actor} bookmarked "{targetTitle}"', '{actor} and {others} others bookmarked "{targetTitle}"', 'Someone saved your post'],
    'social.new_follower': ['SOCIAL_INTERACTION', 'P2_STANDARD', 14, 2, 900, '', 0, '新增关注', '{actor} 开始关注你了', '{actor} 等 {count} 位新朋友关注了你', '你有新的关注者', 'New Follower', '{actor} started following you', '{actor} and {others} others started following you', 'You have a new follower'],
    'social.duet_same_sound': ['SOCIAL_INTERACTION', 'P2_STANDARD', 14, 2, 1800, 'soundId', 0, '合拍与同款原声', '{actor} 使用你的原声创作了《{targetTitle}》', '{actor} 等 {count} 位创作者使用了你的原声合拍', '有人用你的原声合拍了新作', 'Duet & Same Sound', '{actor} created a duet with your sound "{targetTitle}"', '{actor} and {others} creators used your sound', 'Someone used your sound in a new post'],

    'creator.new_post': ['CREATOR_SUBSCRIPTION', 'P2_STANDARD', 14, 3, 1800, '', 0, '关注上新', '你关注的 {creator} 发布了新作《{title}》', '你关注的 {creator} 等发布了 {count} 条新作', '关注的创作者发布了新内容', 'New Creator Post', '{creator} just posted "{title}"', '{count} new posts from {creator} and others', 'New post from a creator you follow'],
    'creator.new_music_drop': ['CREATOR_SUBSCRIPTION', 'P2_STANDARD', 15, 2, 1800, '', 0, '沙发音乐首发', '沙发音乐首发：{artist} 新歌《{title}》已上线无损母带', '关注的歌手在沙发音乐上线了 {count} 首新曲', '沙发音乐有新歌首发上线', 'SofaMusic New Drop', 'SofaMusic Drop: "{title}" by {artist} is out now in lossless', '{count} new tracks dropped on SofaMusic', 'New music release on SofaMusic'],
    'creator.live_started': ['CREATOR_SUBSCRIPTION', 'P1_REALTIME', 15, 2, 600, '', 0, '开播提醒', '{creator} 正在直播《{title}》，点击立即围观', '{creator} 等 {count} 位关注的主播正在直播', '关注的直播间已开播', 'Live Now', '{creator} is LIVE now: "{title}"', '{creator} and {others} creators are LIVE now', 'A creator you follow is live'],
    'creator.drama_episode_update': ['CREATOR_SUBSCRIPTION', 'P2_STANDARD', 14, 2, 1800, 'seriesId', 0, '追更提醒', '你追更的《{title}》已更新至第 {episode} 集', '你追更的短剧与连载更新了 {count} 集新内容', '追更短剧或连载有更新', 'New Episode', '"{title}" Episode {episode} is now available', '{count} new episodes ready in your watchlist', 'New episode available in your watchlist'],
    'creator.audit_result': ['CREATOR_SUBSCRIPTION', 'P1_REALTIME', 15, 3, 600, '', 0, '作品审核结果', '作品《{title}》审核结果：{result}', '你有 {count} 条作品审核结果已出炉', '你有一条作品审核进度通知', 'Content Review Update', 'Review update for "{title}": {result}', '{count} content review decisions are ready', 'You have a content review update'],
    'creator.takedown_appeal': ['CREATOR_SUBSCRIPTION', 'P1_REALTIME', 15, 0, 0, '', 0, '内容管控与申诉进展', '《{title}》管控/申诉更新：{status}（{detail}）', '你有 {count} 条内容下架与申诉进展待查看', '你有一条内容管控或申诉状态更新', 'Governance & Appeal Update', 'Appeal update for "{title}": {status} ({detail})', '{count} takedown and appeal updates available', 'Content governance or appeal update'],
    'creator.milestone_earnings': ['CREATOR_SUBSCRIPTION', 'P2_STANDARD', 14, 2, 3600, '', 0, '创作里程碑与激励', '恭喜！《{title}》达成「{milestone}」里程碑，激励已入账', '本周期共达成 {count} 项创作里程碑与激励结算', '创作里程碑与激励已更新', 'Creator Milestone', 'Congrats! "{title}" hit the "{milestone}" milestone', '{count} creator milestones and earnings updates', 'Creator milestone update'],

    'commerce.order_status': ['COMMERCE_LOCALLIFE', 'P1_REALTIME', 15, 3, 600, 'orderId', 0, '订单状态更新', '订单「{itemTitle}」状态更新：{status}', '你有 {count} 笔订单状态已更新', '你的订单状态有新进展', 'Order Update', 'Order "{itemTitle}" is now {status}', '{count} orders have status updates', 'Your order status has been updated'],
    'commerce.logistics_customs': ['COMMERCE_LOCALLIFE', 'P1_REALTIME', 15, 2, 900, 'shipmentId', 0, '物流与清关动态', '包裹「{itemTitle}」物流更新：{checkpoint}', '你有 {count} 件跨境/本地包裹物流已推进', '跨境物流或包裹动态更新', 'Logistics & Customs', 'Shipment "{itemTitle}" update: {checkpoint}', '{count} shipments reached new checkpoints', 'Parcel and customs status updated'],
    'commerce.price_drop_restock': ['COMMERCE_LOCALLIFE', 'P2_STANDARD', 14, 2, 1800, '', 0, '降价与补货提醒', '心愿单「{itemTitle}」{eventLabel}，现价 {price}', '收藏夹中有 {count} 件商品降价或补货', '心愿单商品有降价或补货', 'Price Drop & Restock', 'Wishlist "{itemTitle}" {eventLabel} — now {price}', '{count} saved items dropped in price or restocked', 'Wishlist item price drop or restock'],
    'commerce.coupon_expiring': ['COMMERCE_LOCALLIFE', 'P2_STANDARD', 14, 2, 3600, '', 0, '优惠券即将到期', '「{couponName}」将在 {hoursLeft} 小时后过期，别忘使用', '你有 {count} 张专属优惠券即将到期', '你有优惠券即将到期', 'Voucher Expiring Soon', '"{couponName}" expires in {hoursLeft} hours', '{count} vouchers are expiring soon', 'You have an expiring voucher'],
    'commerce.refund_aftersale': ['COMMERCE_LOCALLIFE', 'P1_REALTIME', 15, 2, 900, 'orderId', 0, '售后与退款进度', '订单「{itemTitle}」售后/退款进度：{status}', '你有 {count} 笔售后与退款单进度更新', '售后退款进度有新进展', 'Refund & After-Sale', 'After-sale update for "{itemTitle}": {status}', '{count} refund and after-sale updates', 'Refund or after-sale status updated'],
    'commerce.dezi_queue_ready': ['COMMERCE_LOCALLIFE', 'P0_CRITICAL', 15, 0, 0, '', 1, '嘚滋排号到号提醒', '{storeName} {queueNo} 号{status}，请及时前往入座/取餐', '你有 {count} 条门店排号与取餐状态更新', '餐饮排号或取餐状态提醒', 'Dezi Queue Alert', '{storeName} ticket {queueNo} — {status}. Please head to the counter.', '{count} dining queue alerts', 'Restaurant queue alert'],

    'finsec.new_device_login': ['FINANCE_SECURITY_ISOLATED', 'P0_CRITICAL', 15, 0, 0, '', 1, '新设备登录安全预警', '账号在 {location} 的新设备「{device}」登录，如非本人请立即冻结', '检测到 {count} 次新设备安全登录事件，请立即核查', '检测到新设备安全登录提醒', 'New Device Sign-In Alert', 'New sign-in from "{device}" ({location}). Freeze account if unrecognized.', '{count} new device sign-in alerts — review immediately', 'New device sign-in security alert'],
    'finsec.security_2fa_change': ['FINANCE_SECURITY_ISOLATED', 'P0_CRITICAL', 15, 0, 0, '', 1, '安全策略变更提醒', '你的 {settingName} 已于 {time} 更新，如非本人操作请立即申诉冻结', '检测到 {count} 项账户安全策略变更记录', '账户安全凭证发生变更', 'Security Policy Changed', 'Your {settingName} was updated at {time}. Contact support if unauthorized.', '{count} account security policy changes detected', 'Account security setting changed'],
    'finsec.kyc_status': ['FINANCE_SECURITY_ISOLATED', 'P1_REALTIME', 15, 0, 0, '', 0, '合规认证进度', '身份合规认证（KYC/KYB）状态更新：{status}', '你有 {count} 条合规审核状态更新', '身份合规认证进度更新', 'Verification Update', 'Compliance verification (KYC/KYB) status: {status}', '{count} compliance verification updates', 'Identity verification status updated'],
    'finsec.deposit_withdraw_settled': ['FINANCE_SECURITY_ISOLATED', 'P0_CRITICAL', 15, 0, 0, '', 1, '资金清算状态更新', '{direction}已确认：{amount} {currency}（流水尾号 {refTail}）', '共有 {count} 笔充提与资金清算状态已更新', '你有一笔资金清算状态更新', 'Settlement Completed', '{direction} settled: {amount} {currency} (Ref …{refTail})', '{count} deposit or withdrawal settlements completed', 'You have a settlement status update'],
    'finsec.risk_limit_alert': ['FINANCE_SECURITY_ISOLATED', 'P0_CRITICAL', 15, 0, 0, '', 1, '紧急风控预警', '{ruleName} 已触达风控阈值（{detail}），请立即核查处理', '触发 {count} 条紧急风控限额预警，请立即处理', '账户触发风险与仓位预警', 'Urgent Risk Alert', '{ruleName} threshold reached ({detail}). Review immediately.', '{count} urgent risk alerts require immediate attention', 'Account risk limit alert'],
    'finsec.treasury_yield_settled': ['FINANCE_SECURITY_ISOLATED', 'P1_REALTIME', 14, 2, 3600, '', 0, '财资生息结算', '{productName} 本期收益 {amount} {currency} 已计入账户', '本周期共完成 {count} 笔财资生息与质押分红结算', '财资生息与权益结算通知', 'Treasury Yield Credited', '{amount} {currency} yield credited from {productName}', '{count} treasury yield settlements credited', 'Treasury yield settlement notice'],

    'ai.generation_ready': ['AI_AGENT_WORKFLOW', 'P1_REALTIME', 15, 3, 600, '', 0, 'AI 生成完成', 'AI 创作任务「{taskTitle}」已生成完毕，点击预览结果', '你有 {count} 项 AI 生成任务已完成', '你的 AI 生成任务已完成', 'AI Generation Ready', 'Your AI task "{taskTitle}" has finished generating', '{count} AI generation tasks are ready to preview', 'Your AI task is ready'],
    'ai.daily_briefing': ['AI_AGENT_WORKFLOW', 'P2_STANDARD', 14, 2, 43200, '', 0, 'AI 每日简报', 'AI 智能体每日简报：{summary}', '累计 {count} 份 AI 业务简报待查阅', '你的 AI 每日简报已送达', 'AI Daily Briefing', 'AI Daily Briefing: {summary}', '{count} AI briefings waiting for review', 'Your AI daily briefing is ready'],
    'ai.agent_action_needed': ['AI_AGENT_WORKFLOW', 'P1_REALTIME', 15, 3, 300, '', 0, 'AI 工作流待确认', '智能体「{agentName}」请求审批「{actionTitle}」', '有 {count} 项 AI 工作流步骤等待你确认', '智能体工作流需要你的确认', 'Agent Approval Needed', 'Agent "{agentName}" awaits confirmation for "{actionTitle}"', '{count} AI workflow actions require your approval', 'Agent workflow needs your confirmation'],
    'ai.compute_node_status': ['AI_AGENT_WORKFLOW', 'P1_REALTIME', 15, 2, 600, 'nodeId', 0, '算力节点状态', '算力节点「{nodeName}」状态变更：{status}', '有 {count} 个算力节点运行状态发生变化', '算力节点运行状态变更', 'Compute Node Status', 'Compute node "{nodeName}" status: {status}', '{count} compute node status updates', 'Compute node status changed'],

    'system.release_update': ['SYSTEM_GOVERNANCE', 'P2_STANDARD', 14, 2, 86400, '', 0, '版本更新播报', '{appName} {version} 已发布：{highlight}', '{appName} 近期发布了 {count} 项版本更新', '新版本功能升级通知', 'Version Update', '{appName} {version} is live: {highlight}', '{count} recent release updates for {appName}', 'New version update available'],
    'system.announcement': ['SYSTEM_GOVERNANCE', 'P2_STANDARD', 14, 2, 1800, '', 0, '官方公告', '官方公告：{title}', '你有 {count} 条平台官方公告未读', '收到一条平台官方公告', 'Official Announcement', 'Official Announcement: {title}', '{count} unread official announcements', 'New official platform announcement'],
    'system.vip_expiring': ['SYSTEM_GOVERNANCE', 'P2_STANDARD', 14, 2, 86400, '', 0, '会员权益到期提醒', '你的 {tierName} 权益将于 {daysLeft} 天后到期，续费享无缝保障', '你有 {count} 项生态会员权益即将到期', '会员权益到期提醒', 'Membership Expiring', 'Your {tierName} membership expires in {daysLeft} days', '{count} membership benefits expiring soon', 'Membership renewal notice'],
    'system.penalty_warning': ['SYSTEM_GOVERNANCE', 'P0_CRITICAL', 15, 0, 0, '', 1, '平台合规警示', '平台合规提醒：{reason}（处理措施：{action}）', '你有 {count} 条重要平台合规与处罚提醒', '收到一条平台合规提醒', 'Compliance Notice', 'Compliance Notice: {reason} (Action: {action})', '{count} important compliance notices require review', 'Platform compliance notice'],
    'system.privacy_policy': ['SYSTEM_GOVERNANCE', 'P2_STANDARD', 12, 2, 86400, '', 0, '隐私与协议更新', '《{docTitle}》已更新，点击查阅核心变更与你的隐私控制权', '有 {count} 份隐私与协议条款已更新', '隐私与服务条款更新说明', 'Privacy & Policy Update', '"{docTitle}" has been updated. Review your privacy choices.', '{count} privacy and policy updates available', 'Privacy and terms policy update'],

    'growth.daily_digest': ['GROWTH_DIGEST', 'P3_DIGEST', 6, 2, 86400, '', 0, '今日精选摘要', '今日精选：{headline}', '为你整理了 {count} 条今日精选动态', '今日为你整理的精选动态', 'Daily Digest', "Today's Digest: {headline}", '{count} curated highlights in your daily digest', 'Your curated daily digest is ready'],
    'growth.friend_trending': ['GROWTH_DIGEST', 'P3_DIGEST', 6, 2, 21600, '', 0, '好友圈热议', '好友 {actor} 等正在热议《{topic}》', '好友圈有 {count} 条热门互动等你围观', '好友圈有热门新动态', 'Trending with Friends', '{actor} and friends are talking about "{topic}"', '{count} trending moments from your circle', 'Trending activity among your friends'],
    'growth.winback_gentle': ['GROWTH_DIGEST', 'P3_DIGEST', 6, 2, 604800, '', 0, '好久不见', '好久不见！你离开期间有 {updates} 条关注动态与新内容', '离开期间累计有 {count} 条精选新动态等你查看', '回来瞧瞧近期新变化', 'Welcome Back', 'Welcome back! {updates} new updates arrived while you were away', '{count} curated highlights waiting for you', "See what's new while you were away"],
    'growth.campaign_invite': ['GROWTH_DIGEST', 'P3_DIGEST', 6, 2, 259200, '', 0, '限时活动邀请', '限时邀请：「{campaignName}」已开启，{reward}', '近期有 {count} 项生态专属活动正在进行', '限时创作或福利活动邀请', 'Special Event', 'Special Event: "{campaignName}" is open — {reward}', '{count} ecosystem events currently live', 'Special event invitation'],
  };

  var FALLBACK_VARS = {
    zh: {
      sender: '好友', actor: '有用户', creator: '关注创作者', artist: '关注歌手',
      groupName: '群聊', preview: '点击查看详情', mediaType: '多媒体消息', note: '希望添加你为好友',
      callType: '语音', callStatus: '未接来电', packetLabel: '红包', greeting: '恭喜发财',
      targetTitle: '你的动态', title: '新内容', episode: '最新', result: '已更新',
      status: '状态已更新', detail: '点击查看', milestone: '人气突破', itemTitle: '商品订单',
      checkpoint: '包裹状态更新', eventLabel: '已降价', price: '优惠价', couponName: '专属券',
      hoursLeft: '24', storeName: '嘚滋门店', queueNo: 'A01', location: '异地网络',
      device: '新终端', settingName: '双重验证', time: '刚刚', direction: '资金清算',
      amount: '一笔资金', currency: 'USDF', refTail: '****', ruleName: '仓位/限额规则',
      productName: '生息资产池', taskTitle: 'AI 创作任务', summary: '点击查看今日简报',
      agentName: 'AI 助手', actionTitle: '待审批步骤', nodeName: '算力节点',
      appName: config.appName, version: '最新版本', highlight: '体验与安全升级',
      tierName: 'SVIP 会员', daysLeft: '3', reason: '社区合规提醒', action: '点击查看详情',
      docTitle: '隐私与服务协议', headline: '点击查看今日亮点', topic: '热门话题',
      updates: '多', campaignName: '创作者激励计划', reward: '点击查看详情',
    },
    en: {
      sender: 'A friend', actor: 'Someone', creator: 'A creator', artist: 'An artist',
      groupName: 'Group chat', preview: 'Tap to view', mediaType: 'media item', note: 'Would like to connect',
      callType: 'voice', callStatus: 'Missed', packetLabel: 'red packet', greeting: 'Best wishes',
      targetTitle: 'your post', title: 'New content', episode: 'latest', result: 'Updated',
      status: 'Updated', detail: 'Tap to review', milestone: 'Milestone', itemTitle: 'your order',
      checkpoint: 'Checkpoint updated', eventLabel: 'dropped in price', price: 'new price', couponName: 'Voucher',
      hoursLeft: '24', storeName: 'Dezi Store', queueNo: 'A01', location: 'unrecognized location',
      device: 'New Device', settingName: '2FA settings', time: 'just now', direction: 'Settlement',
      amount: 'funds', currency: 'USDF', refTail: '****', ruleName: 'Risk rule',
      productName: 'Treasury Pool', taskTitle: 'AI task', summary: 'Tap to read briefing',
      agentName: 'AI Assistant', actionTitle: 'Pending action', nodeName: 'Compute Node',
      appName: config.appNameEn, version: 'latest', highlight: 'Security and experience upgrades',
      tierName: 'SVIP', daysLeft: '3', reason: 'Compliance notice', action: 'Review details',
      docTitle: 'Privacy & Terms', headline: 'Tap for highlights', topic: 'Trending topic',
      updates: 'several', campaignName: 'Creator Rewards', reward: 'Tap to explore',
    },
  };

  function interpolate(tpl, loc, vars, aggCount) {
    var count = aggCount && aggCount > 1 ? aggCount : 1;
    var others = Math.max(1, count - 1);
    var fb = FALLBACK_VARS[loc === 'en' ? 'en' : 'zh'];
    return String(tpl || '').replace(/\{([a-zA-Z0-9_]+)\}/g, function (_, k) {
      if (k === 'count') return String(count);
      if (k === 'others') return String(others);
      if (vars && vars[k] !== undefined && vars[k] !== null && String(vars[k]).trim() !== '') {
        return String(vars[k]);
      }
      return fb[k] !== undefined ? fb[k] : '';
    });
  }

  var LIVE_CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;
  var liveConfig = { templateOverrides: {}, fetchedAtMs: 0 };

  function renderCopy(typeId, loc, vars, aggCount, privacyMasked) {
    var s = RAW_SPECS[typeId];
    if (!s) return null;
    var ov = (liveConfig.templateOverrides && liveConfig.templateOverrides[typeId]) || null;
    var isEn = loc === 'en';
    var title = isEn ? ((ov && ov.titleEn) || s[11]) : ((ov && ov.titleZh) || s[7]);
    var body;
    if (privacyMasked) {
      body = isEn ? ((ov && ov.privacyMaskEn) || s[14]) : ((ov && ov.privacyMaskZh) || s[10]);
    } else if (aggCount && aggCount > 1) {
      body = interpolate(isEn ? ((ov && ov.aggregatedEn) || s[13]) : ((ov && ov.aggregatedZh) || s[9]), loc, vars, aggCount);
    } else {
      body = interpolate(isEn ? ((ov && ov.bodyEn) || s[12]) : ((ov && ov.bodyZh) || s[8]), loc, vars, 1);
    }
    return { title: title, body: body };
  }

  /* =========================================================================
   * 3. Storage, Preferences, Quiet Hours, Cross-Modal Lock & Permission Probe
   * ========================================================================= */
  function lsGet(key) {
    try { return window.localStorage ? window.localStorage.getItem(key) : null; } catch (_) { return null; }
  }
  function lsSet(key, val) {
    try { if (window.localStorage) window.localStorage.setItem(key, val); } catch (_) {}
  }
  function ssGet(key) {
    try { return window.sessionStorage ? window.sessionStorage.getItem(key) : null; } catch (_) { return null; }
  }
  function ssSet(key, val) {
    try { if (window.sessionStorage) window.sessionStorage.setItem(key, val); } catch (_) {}
  }

  function getSessionId() {
    var s = ssGet(ENGAGEMENT_SESSION_KEY);
    if (s) return s;
    s = 'sm_sess_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    ssSet(ENGAGEMENT_SESSION_KEY, s);
    return s;
  }

  function buildDefaultPrefs() {
    var allowed = getAllowedDomains();
    var domMap = {};
    for (var i = 0; i < DOMAINS.length; i++) {
      var d = DOMAINS[i];
      domMap[d.id] = allowed.indexOf(d.id) !== -1 ? Boolean(d.defaultOn) : false;
    }
    return {
      locale: detectLocale(),
      privacyLockscreen: config.isBu02,
      quietHours: { enabled: true, startHour: 23, endHour: 8 },
      domains: domMap,
    };
  }

  function loadPrefs() {
    var def = buildDefaultPrefs();
    var raw = lsGet(storageNamespace + '::prefs');
    if (!raw) return def;
    try {
      var p = JSON.parse(raw);
      if (p && (p.locale === 'zh' || p.locale === 'en')) def.locale = p.locale;
      if (p && typeof p.privacyLockscreen === 'boolean') def.privacyLockscreen = p.privacyLockscreen;
      if (p && p.quietHours && typeof p.quietHours === 'object') {
        if (typeof p.quietHours.enabled === 'boolean') def.quietHours.enabled = p.quietHours.enabled;
        if (typeof p.quietHours.startHour === 'number') def.quietHours.startHour = p.quietHours.startHour;
        if (typeof p.quietHours.endHour === 'number') def.quietHours.endHour = p.quietHours.endHour;
      }
      if (p && p.domains && typeof p.domains === 'object') {
        var allowed = getAllowedDomains();
        for (var i = 0; i < allowed.length; i++) {
          var k = allowed[i];
          if (typeof p.domains[k] === 'boolean') def.domains[k] = p.domains[k];
        }
      }
    } catch (_) {}
    return def;
  }

  function loadInbox() {
    var raw = lsGet(storageNamespace + '::inbox');
    if (!raw) return [];
    try {
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (it) {
        return it && it.id && it.type && isDomainAllowed(it.domain);
      });
    } catch (_) {
      return [];
    }
  }

  function loadPromptState() {
    var def = { deferCount: 0, cooldownUntil: 0, lastPromptedAt: 0, passiveBannerOnly: false };
    var raw = lsGet(storageNamespace + '::prompt_state');
    if (!raw) return def;
    try {
      var p = JSON.parse(raw);
      if (p && typeof p === 'object') {
        def.deferCount = Number(p.deferCount || 0);
        def.cooldownUntil = Number(p.cooldownUntil || 0);
        def.lastPromptedAt = Number(p.lastPromptedAt || 0);
        def.passiveBannerOnly = Boolean(p.passiveBannerOnly);
      }
    } catch (_) {}
    return def;
  }

  var state = {
    prefs: loadPrefs(),
    items: loadInbox(),
    promptState: loadPromptState(),
    activeModal: null, // 'permission' | 'center' | null
    activeCenterDomain: 'ALL',
    activeCenterTab: 'inbox', // 'inbox' | 'settings'
    permNotice: '',
  };

  function savePrefs() { lsSet(storageNamespace + '::prefs', JSON.stringify(state.prefs)); }
  function saveInbox() { lsSet(storageNamespace + '::inbox', JSON.stringify(state.items.slice(0, MAX_INBOX_ITEMS))); }
  function savePromptState() { lsSet(storageNamespace + '::prompt_state', JSON.stringify(state.promptState)); }

  function applyLiveConsolePayload(data) {
    if (!data || typeof data !== 'object') return;
    if (data.templateOverrides && typeof data.templateOverrides === 'object') {
      var filtered = {};
      var keys = Object.keys(data.templateOverrides);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var spec = RAW_SPECS[k];
        if (spec && isDomainAllowed(spec[0])) {
          filtered[k] = data.templateOverrides[k];
        }
      }
      liveConfig.templateOverrides = filtered;
    }
    var hasLocalPrefs = Boolean(lsGet(storageNamespace + '::prefs'));
    if (!hasLocalPrefs) {
      if (data.quietHours && typeof data.quietHours === 'object') {
        if (typeof data.quietHours.enabled === 'boolean') state.prefs.quietHours.enabled = data.quietHours.enabled;
        if (typeof data.quietHours.startHour === 'number') state.prefs.quietHours.startHour = data.quietHours.startHour;
        if (typeof data.quietHours.endHour === 'number') state.prefs.quietHours.endHour = data.quietHours.endHour;
      }
      if (typeof data.defaultPrivacyMask === 'boolean') {
        state.prefs.privacyLockscreen = config.isBu02 ? true : data.defaultPrivacyMask;
      }
    }
    if (config.isBu02) state.prefs.privacyLockscreen = true;
    liveConfig.fetchedAtMs = Date.now();
  }

  function fetchLiveConsoleConfig(forceRefresh) {
    if (!config.consoleOrigin) return;
    var cacheKey = 'sm_notif_pubcfg_' + storageNamespace;
    if (!forceRefresh) {
      var cachedRaw = ssGet(cacheKey);
      if (cachedRaw) {
        try {
          var cached = JSON.parse(cachedRaw);
          if (cached && typeof cached.fetchedAtMs === 'number' && Date.now() - cached.fetchedAtMs < LIVE_CONFIG_CACHE_TTL_MS) {
            applyLiveConsolePayload(cached.data);
            return;
          }
        } catch (_) {}
      }
    }
    if (typeof fetch !== 'function') return;
    try {
      var qs = '?projectId=' + encodeURIComponent(config.projectId);
      if (config.firewallZone) qs += '&firewallZone=' + encodeURIComponent(config.firewallZone);
      var url = config.consoleOrigin + '/api/matrix/engagement/public-config' + qs;
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 2500) : null;
      fetch(url, { method: 'GET', mode: 'cors', signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) { return res && res.ok ? res.json() : null; })
        .then(function (json) {
          if (json && json.ok) {
            applyLiveConsolePayload(json);
            ssSet(cacheKey, JSON.stringify({ fetchedAtMs: Date.now(), data: json }));
          }
        })
        .catch(function () {})
        .then(function () { if (timer) clearTimeout(timer); });
    } catch (_) {}
  }

  function reportPushMetric(eventName, messageType) {
    if (!config.consoleOrigin || !eventName) return;
    var url = config.consoleOrigin + '/api/matrix/engagement/push-metrics';
    var payload = {
      projectId: config.projectId,
      bu: config.bu,
      firewallZone: config.firewallZone || undefined,
      event: eventName,
      messageType: messageType || undefined,
    };
    var bodyStr = '';
    try {
      bodyStr = JSON.stringify(payload);
    } catch (_) {
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' && typeof Blob === 'function') {
        var blob = new Blob([bodyStr], { type: 'application/json' });
        if (navigator.sendBeacon(url, blob)) return;
      }
    } catch (_) {}
    if (typeof fetch !== 'function') return;
    try {
      var headers = { 'Content-Type': 'application/json', 'X-ShineMight-Site': config.projectId };
      if (config.firewallZone) headers['X-ShineMight-Firewall-Zone'] = config.firewallZone;
      fetch(url, { method: 'POST', headers: headers, body: bodyStr, keepalive: true }).catch(function () {});
    } catch (_) {}
  }

  function recordCrossModalLock() {
    var now = Date.now();
    var rec = {
      source: 'push_permission',
      lastModal: 'push_permission',
      shownAtMs: now,
      shownAt: now,
      sessionId: getSessionId(),
      projectId: config.projectId,
    };
    if (config.firewallZone) rec.firewallZone = config.firewallZone;
    lsSet(ENGAGEMENT_LOCK_KEY, JSON.stringify(rec));
  }

  function readCrossModalLock() {
    var raw = lsGet(ENGAGEMENT_LOCK_KEY);
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      var ts = typeof parsed.shownAtMs === 'number' ? parsed.shownAtMs : parsed.shownAt;
      if (typeof ts !== 'number') return null;
      return {
        source: parsed.source || parsed.lastModal || '',
        shownAt: ts,
        shownAtMs: ts,
        sessionId: parsed.sessionId || '',
        projectId: parsed.projectId || '',
      };
    } catch (_) {
      return null;
    }
  }

  function probePermission() {
    if (window.SofaYesNativePush && typeof window.SofaYesNativePush.requestPermission === 'function') {
      var p1 = typeof window.Notification !== 'undefined' ? window.Notification.permission : 'default';
      return { status: p1 === 'granted' || p1 === 'denied' ? p1 : 'default', bridge: 'sofa_yes_native_push' };
    }
    if (window.SofaAndroid && typeof window.SofaAndroid.requestNotificationPermission === 'function') {
      try {
        var r = window.SofaAndroid.getNotificationPermission ? String(window.SofaAndroid.getNotificationPermission()).toLowerCase() : 'default';
        return { status: r === 'granted' || r === 'denied' ? r : 'default', bridge: 'sofa_android' };
      } catch (_) {
        return { status: 'default', bridge: 'sofa_android' };
      }
    }
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.sofaNative) {
      var p2 = typeof window.Notification !== 'undefined' ? window.Notification.permission : 'default';
      return { status: p2 === 'granted' || p2 === 'denied' ? p2 : 'default', bridge: 'webkit_sofa_native' };
    }
    if (typeof window.Notification !== 'undefined' && typeof window.Notification.requestPermission === 'function') {
      var perm = window.Notification.permission;
      return { status: perm === 'granted' || perm === 'denied' ? perm : 'default', bridge: 'web_notification' };
    }
    return { status: 'unsupported', bridge: 'none' };
  }

  function requestRealPermission() {
    if (window.SofaYesNativePush && typeof window.SofaYesNativePush.requestPermission === 'function') {
      return Promise.resolve(window.SofaYesNativePush.requestPermission())
        .then(function (res) {
          var ok = Boolean(res && (res.granted || res.status === 'granted' || res.status === 'authorized'));
          return { status: ok ? 'granted' : res && res.status === 'denied' ? 'denied' : 'default', granted: ok };
        })
        .catch(function () { return { status: 'denied', granted: false }; });
    }
    if (window.SofaAndroid && typeof window.SofaAndroid.requestNotificationPermission === 'function') {
      return Promise.resolve(window.SofaAndroid.requestNotificationPermission())
        .then(function (res) {
          var ok = res === true || String(res).toLowerCase() === 'granted';
          return { status: ok ? 'granted' : String(res).toLowerCase() === 'denied' ? 'denied' : 'default', granted: ok };
        })
        .catch(function () { return { status: 'denied', granted: false }; });
    }
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.sofaNative) {
      try {
        window.webkit.messageHandlers.sofaNative.postMessage({
          action: 'requestNotificationPermission',
          source: 'matrix-notifications',
        });
      } catch (_) {}
    }
    if (typeof window.Notification !== 'undefined' && typeof window.Notification.requestPermission === 'function') {
      return Promise.resolve(window.Notification.requestPermission())
        .then(function (p) {
          return { status: p === 'granted' || p === 'denied' ? p : 'default', granted: p === 'granted' };
        })
        .catch(function () { return { status: 'denied', granted: false }; });
    }
    return Promise.resolve({ status: 'unsupported', granted: false });
  }

  function isQuietNow(dateObj) {
    var q = state.prefs.quietHours;
    if (!q || !q.enabled) return false;
    var h = (dateObj || new Date()).getHours();
    if (q.startHour === q.endHour) return true;
    if (q.startHour > q.endHour) return h >= q.startHour || h < q.endHour;
    return h >= q.startHour && h < q.endHour;
  }

  function getClientPlatform() {
    if (window.SofaAndroid) return 'android_native';
    if (window.SofaYesNativePush || (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.sofaNative)) {
      return 'ios_native';
    }
    var ua = (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '').toLowerCase();
    if (/iphone|ipad|ipod/.test(ua) && /safari/.test(ua) && !/crios|fxios/.test(ua)) return 'ios_safari';
    if (/android|mobile|iphone|ipad/.test(ua)) return 'mobile_web';
    return 'chrome_desktop';
  }

  function getRecoverySteps(loc, appLabel) {
    var p = getClientPlatform();
    if (loc === 'en') {
      if (p === 'ios_native') return ['Open iOS Settings → Apps', 'Select "' + appLabel + '" → Notifications', 'Turn on "Allow Notifications", then tap Verify below'];
      if (p === 'android_native') return ['Open Android Settings → Apps', 'Select "' + appLabel + '" → Notifications', 'Enable All notifications, then tap Verify below'];
      if (p === 'ios_safari') return ['Tap the site settings (aA) button in Safari bar', 'Open Website Settings → Notifications', 'Switch Deny to Allow, then tap Verify below'];
      if (p === 'mobile_web') return ['Open Site Settings from your browser bar menu', 'Find Notifications under Permissions and set Allow', 'Return here and tap Verify Status'];
      return ['Click the lock / site-settings icon in the address bar', 'Switch Notifications from Block to Allow', 'Return here and click "Verify Status"'];
    }
    if (p === 'ios_native') return ['打开系统「设置」并找到应用列表', '进入「' + appLabel + '」→「通知」', '开启「允许通知」后返回点击下方重检'];
    if (p === 'android_native') return ['打开手机「设置」→「应用管理」', '选择「' + appLabel + '」→「通知管理」', '开启「允许通知」后返回点击重检即可生效'];
    if (p === 'ios_safari') return ['轻点 Safari 地址栏左侧「网站设置 / 大小」', '进入「网站设置」并找到「通知」', '由「拒绝」改为「允许」后点击下方重检'];
    if (p === 'mobile_web') return ['打开手机浏览器地址栏菜单「站点信息 / 权限」', '找到「通知」权限并修改为「允许」', '返回本页面点击下方「我已开启，立即重检」'];
    return ['点击浏览器地址栏左侧的「锁形 / 站点设置」图标', '将「通知」权限开关从「拦截」切换为「允许」', '返回本弹窗点击「我已开启，立即重检」即可生效'];
  }

  /* =========================================================================
   * 4. Core Push Dispatch, Aggregation & Real OS / Native Forwarding
   * ========================================================================= */
  function dispatchExternalPush(item, bodyText) {
    if (window.SofaYesNativePush && typeof window.SofaYesNativePush.scheduleLocal === 'function') {
      try {
        window.SofaYesNativePush.scheduleLocal({
          id: item.id,
          title: item.title,
          body: bodyText,
          sound: item.priority === 'P0_CRITICAL' ? 'ringtone' : 'default',
        });
        return { osPush: true, nativeBridge: true };
      } catch (_) {}
    }
    if (window.SofaAndroid && typeof window.SofaAndroid.scheduleNotification === 'function') {
      try {
        window.SofaAndroid.scheduleNotification(
          JSON.stringify({ id: item.id, title: item.title, body: bodyText, priority: item.priority })
        );
        return { osPush: true, nativeBridge: true };
      } catch (_) {}
    }
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.sofaNative) {
      try {
        window.webkit.messageHandlers.sofaNative.postMessage({
          action: 'scheduleLocalNotification',
          id: item.id,
          title: item.title,
          body: bodyText,
          priority: item.priority,
        });
        return { osPush: true, nativeBridge: true };
      } catch (_) {}
    }
    var probe = probePermission();
    if (probe.status === 'granted' && typeof window.Notification === 'function') {
      try {
        var n = new window.Notification(item.title, { body: bodyText, tag: item.groupKey });
        n.onclick = function () {
          if (typeof window.focus === 'function') window.focus();
          openCenter();
          if (typeof n.close === 'function') n.close();
        };
        return { osPush: true, nativeBridge: false };
      } catch (_) {}
    }
    return { osPush: false, nativeBridge: false };
  }

  function pushNotification(typeId, vars, opts) {
    var options = opts || {};
    var loc = state.prefs.locale;
    var spec = RAW_SPECS[typeId];
    if (!spec) {
      return {
        ok: false,
        errorCode: 'ERR_UNKNOWN_MESSAGE_TYPE',
        errorMessage: loc === 'en' ? 'Unrecognized notification type.' : '未识别的消息类型标识。',
      };
    }
    var domainId = spec[0];
    if (!isDomainAllowed(domainId)) {
      return {
        ok: false,
        errorCode: 'ERR_FIREWALL_DOMAIN_BLOCKED',
        errorMessage:
          loc === 'en'
            ? 'Blocked by BU-02 Financial Compliance Firewall: category forbidden in this cabin.'
            : '已受 BU-02 金融合规防火墙拦截：当前隔离舱仅允许金控安全与系统治理类通知。',
      };
    }
    var priority = spec[1];
    var tplOv = (liveConfig.templateOverrides && liveConfig.templateOverrides[typeId]) || null;
    if (tplOv && tplOv.enabled === false && priority !== 'P0_CRITICAL') {
      return {
        ok: false,
        errorCode: 'ERR_TEMPLATE_DISABLED',
        errorMessage: loc === 'en' ? 'This message template is currently disabled by admin configuration.' : '该消息模板已在总控台关闭。',
      };
    }
    if (state.prefs.domains[domainId] === false && priority !== 'P0_CRITICAL') {
      return {
        ok: false,
        errorCode: 'ERR_DOMAIN_MUTED',
        errorMessage: loc === 'en' ? 'Category muted by user preferences.' : '该消息分类已静音。',
      };
    }

    var nowMs = typeof options.now === 'number' ? options.now : Date.now();
    var foldAfter = spec[3];
    var windowSec = spec[4];
    var groupField = spec[5];
    var quietBypass = tplOv && typeof tplOv.quietHoursBypass === 'boolean' ? tplOv.quietHoursBypass : spec[6] === 1;
    var maskBits = spec[2];
    var safeVars = vars || {};
    var gVal = groupField && safeVars[groupField] ? String(safeVars[groupField]) : '';
    var groupKey = options.groupKey || (gVal ? typeId + '::' + gVal : typeId);

    var target = null;
    var folded = false;
    if (foldAfter >= 2 && windowSec > 0) {
      var winMs = windowSec * 1000;
      for (var i = 0; i < state.items.length; i++) {
        var ex = state.items[i];
        if (ex.type === typeId && ex.groupKey === groupKey && nowMs - ex.updatedAt <= winMs) {
          var nextCount = (ex.aggregatedCount || 1) + 1;
          var mergedVars = Object.assign({}, ex.vars || {}, safeVars);
          var cNorm = renderCopy(typeId, loc, mergedVars, nextCount >= foldAfter ? nextCount : 1, false);
          var cMask = renderCopy(typeId, loc, mergedVars, nextCount >= foldAfter ? nextCount : 1, true);
          target = {
            id: ex.id,
            type: typeId,
            domain: domainId,
            priority: priority,
            title: cNorm.title,
            body: cNorm.body,
            maskedBody: cMask.body,
            vars: mergedVars,
            groupKey: groupKey,
            aggregatedCount: nextCount,
            createdAt: ex.createdAt,
            updatedAt: nowMs,
            unread: true,
            actionUrl: options.actionUrl || ex.actionUrl || '',
          };
          state.items.splice(i, 1);
          state.items.unshift(target);
          folded = nextCount >= foldAfter;
          break;
        }
      }
    }

    if (!target) {
      var rNorm = renderCopy(typeId, loc, safeVars, 1, false);
      var rMask = renderCopy(typeId, loc, safeVars, 1, true);
      target = {
        id: 'smn_' + nowMs.toString(36) + '_' + Math.random().toString(36).slice(2, 7),
        type: typeId,
        domain: domainId,
        priority: priority,
        title: rNorm.title,
        body: rNorm.body,
        maskedBody: rMask.body,
        vars: Object.assign({}, safeVars),
        groupKey: groupKey,
        aggregatedCount: 1,
        createdAt: nowMs,
        updatedAt: nowMs,
        unread: true,
        actionUrl: options.actionUrl || '',
      };
      state.items.unshift(target);
      if (state.items.length > MAX_INBOX_ITEMS) state.items = state.items.slice(0, MAX_INBOX_ITEMS);
    }

    saveInbox();

    var suppressedQuiet = isQuietNow(new Date(nowMs)) && !quietBypass;
    var osPush = false;
    var nativeBridge = false;
    var inAppBanner = false;

    if (!suppressedQuiet) {
      var displayBody = state.prefs.privacyLockscreen ? target.maskedBody : target.body;
      if ((maskBits & 1) !== 0 || options.forceBanner) {
        showTopBanner(target, displayBody);
        inAppBanner = true;
      }
      if ((maskBits & 2) !== 0) {
        var ext = dispatchExternalPush(target, displayBody);
        osPush = ext.osPush;
        nativeBridge = ext.nativeBridge;
      }
    }

    if (state.activeModal === 'center') renderShadow();

    reportPushMetric('DELIVERED', typeId);

    return {
      ok: true,
      item: target,
      folded: folded,
      suppressedByQuietHours: suppressedQuiet,
      deliveredChannels: { inbox: true, inAppBanner: inAppBanner, osPush: osPush, nativeBridge: nativeBridge },
    };
  }

  /* =========================================================================
   * 5. Isolated Shadow-DOM UI (Apple Dark Glassmorphism · 120Hz Spring Feel)
   * ========================================================================= */
  var hostEl = null;
  var shadow = null;
  var bannerTimer = null;

  var SHADOW_CSS = [
    '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue",sans-serif;}',
    '.sm-backdrop{position:fixed;inset:0;z-index:2147483300;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,0.74);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);overscroll-behavior:none;animation:smFade .2s cubic-bezier(.22,1,.36,1) both;}',
    '.sm-card{position:relative;width:100%;max-width:420px;max-height:88vh;display:flex;flex-direction:column;background:#121214;color:#F5F5F7;border:1px solid rgba(255,255,255,0.1);border-radius:24px;padding:22px 22px calc(20px + env(safe-area-inset-bottom,0px));box-shadow:0 28px 72px rgba(0,0,0,0.82);overflow:hidden;animation:smSpring .34s cubic-bezier(.22,1.15,.36,1) both;}',
    '.sm-card.wide{max-width:480px;height:82vh;}',
    '.sm-grabber{display:none;width:36px;height:4px;border-radius:9999px;background:rgba(255,255,255,0.18);margin:-8px auto 12px;flex-shrink:0;}',
    '@media (max-width:767px){.sm-backdrop{align-items:flex-end;padding:0;}.sm-card{max-width:100%;max-height:90vh;border-radius:24px 24px 0 0;border-bottom:none;animation:smSheet .34s cubic-bezier(.22,1.12,.36,1) both;}.sm-card.wide{height:88vh;}.sm-grabber{display:block;}}',
    '.sm-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;flex-shrink:0;}',
    '.sm-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:9999px;font-size:11px;font-weight:600;white-space:nowrap;flex-shrink:0;background:rgba(16,185,129,0.14);color:#34D399;border:1px solid rgba(16,185,129,0.28);}',
    '.sm-badge.gold{background:rgba(251,191,36,0.12);color:#FDE68A;border-color:rgba(251,191,36,0.28);}',
    '.sm-close{width:32px;height:32px;border-radius:9999px;border:1px solid rgba(255,255,255,0.1);background:#1C1C1E;color:#A1A1AA;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;font-size:16px;transition:background .15s,color .15s;}',
    '.sm-close:hover{background:#2C2C2E;color:#FFF;}',
    '.sm-title{margin:0 0 6px;font-size:19px;font-weight:600;line-height:1.3;color:#FFFFFF;}',
    '.sm-sub{margin:0 0 16px;font-size:13px;line-height:1.5;color:#A1A1AA;}',
    '.sm-list{display:flex;flex-direction:column;gap:10px;margin-bottom:16px;}',
    '.sm-row{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:14px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);font-size:13px;line-height:1.45;color:#E5E5EA;}',
    '.sm-dot{width:20px;height:20px;border-radius:9999px;background:rgba(16,185,129,0.18);color:#34D399;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px;}',
    '.sm-dot.gold{background:rgba(251,191,36,0.18);color:#FBBF24;}',
    '.sm-note{font-size:11.5px;line-height:1.45;color:#8E8E93;margin:0 0 16px;padding:9px 11px;border-radius:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);}',
    '.sm-actions{display:flex;gap:10px;margin-top:auto;flex-shrink:0;}',
    '.sm-btn{flex:1;height:44px;padding:0 14px;border-radius:14px;font-size:14px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:transform .12s,background .15s;}',
    '.sm-btn:active{transform:scale(0.97);}',
    '.sm-btn-primary{background:#10B981;color:#022C22;border:none;}',
    '.sm-btn-primary.gold{background:#FBBF24;color:#1C1917;}',
    '.sm-btn-secondary{background:#1C1C1E;color:#E5E5EA;border:1px solid rgba(255,255,255,0.12);}',
    '.sm-tabs{display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;margin-bottom:10px;scrollbar-width:none;flex-shrink:0;}',
    '.sm-tabs::-webkit-scrollbar{display:none;}',
    '.sm-pill{padding:6px 12px;border-radius:9999px;font-size:12px;font-weight:600;white-space:nowrap;flex-shrink:0;cursor:pointer;background:#1C1C1E;color:#A1A1AA;border:1px solid rgba(255,255,255,0.08);display:inline-flex;align-items:center;gap:5px;}',
    '.sm-pill.active{background:#FFFFFF;color:#000000;border-color:#FFFFFF;}',
    '.sm-scroll{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px;overscroll-behavior:contain;}',
    '.sm-item{padding:12px 13px;border-radius:16px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);cursor:pointer;transition:background .15s;}',
    '.sm-item.unread{border-color:rgba(16,185,129,0.38);background:rgba(16,185,129,0.06);}',
    '.sm-item-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;}',
    '.sm-item-title{font-size:13.5px;font-weight:600;color:#FFF;display:flex;align-items:center;gap:6px;min-width:0;}',
    '.sm-unread-dot{width:7px;height:7px;border-radius:9999px;background:#10B981;flex-shrink:0;}',
    '.sm-time{font-size:11px;color:#8E8E93;white-space:nowrap;flex-shrink:0;}',
    '.sm-item-body{font-size:12.5px;line-height:1.45;color:#D1D1D6;margin:0;}',
    '.sm-agg{display:inline-flex;padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:700;background:rgba(255,255,255,0.12);color:#F5F5F7;white-space:nowrap;flex-shrink:0;}',
    '.sm-switch-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px;border-radius:14px;background:#1C1C1E;border:1px solid rgba(255,255,255,0.08);}',
    '.sm-switch{width:44px;height:26px;border-radius:9999px;border:none;background:#3A3A3C;position:relative;cursor:pointer;flex-shrink:0;transition:background .18s;}',
    '.sm-switch.on{background:#10B981;}',
    '.sm-switch::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:9999px;background:#FFF;transition:transform .2s cubic-bezier(.22,1.2,.36,1);}',
    '.sm-switch.on::after{transform:translateX(18px);}',
    '.sm-toast-wrap{position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483350;width:calc(100% - 24px);max-width:420px;pointer-events:none;}',
    '.sm-toast{pointer-events:auto;display:flex;align-items:flex-start;gap:10px;padding:13px 15px;border-radius:18px;background:rgba(18,18,20,0.94);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,0.14);box-shadow:0 16px 40px rgba(0,0,0,0.65);color:#FFF;cursor:pointer;animation:smDrop .32s cubic-bezier(.22,1.18,.36,1) both;touch-action:none;}',
    '.sm-inline-alert{padding:9px 11px;border-radius:12px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);color:#FDE68A;font-size:12px;margin-bottom:10px;}',
    '@keyframes smFade{from{opacity:0}to{opacity:1}}',
    '@keyframes smSpring{from{opacity:0;transform:scale(0.94) translateY(10px)}to{opacity:1;transform:scale(1) translateY(0)}}',
    '@keyframes smSheet{from{transform:translateY(100%)}to{transform:translateY(0)}}',
    '@keyframes smDrop{from{opacity:0;transform:translateY(-22px) scale(0.96)}to{opacity:1;transform:translateY(0) scale(1)}}',
  ].join('');

  function ensureShadow() {
    if (shadow) return shadow;
    if (!document.body) return null;
    hostEl = document.createElement('div');
    hostEl.id = 'shinemight-matrix-notifications-host';
    document.body.appendChild(hostEl);
    shadow = hostEl.attachShadow ? hostEl.attachShadow({ mode: 'open' }) : hostEl;
    var style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    shadow.appendChild(style);
    var modalRoot = document.createElement('div');
    modalRoot.id = 'sm-modal-root';
    var toastRoot = document.createElement('div');
    toastRoot.id = 'sm-toast-root';
    toastRoot.className = 'sm-toast-wrap';
    shadow.appendChild(modalRoot);
    shadow.appendChild(toastRoot);
    return shadow;
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatRelTime(ts, loc) {
    var diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return loc === 'en' ? 'Just now' : '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + (loc === 'en' ? 'm' : ' 分钟前');
    if (diff < 86400) return Math.floor(diff / 3600) + (loc === 'en' ? 'h' : ' 小时前');
    return Math.floor(diff / 86400) + (loc === 'en' ? 'd' : ' 天前');
  }

  function showTopBanner(item, displayBody) {
    var root = ensureShadow();
    if (!root) return;
    var toastRoot = root.getElementById ? root.getElementById('sm-toast-root') : root.querySelector('#sm-toast-root');
    if (!toastRoot) return;
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }

    var loc = state.prefs.locale;
    var appLabel = loc === 'en' ? config.appNameEn : config.appName;
    toastRoot.innerHTML =
      '<div class="sm-toast" id="sm-active-toast">' +
      '<div class="sm-dot' + (config.isBu02 ? ' gold' : '') + '">●</div>' +
      '<div style="flex:1;min-width:0;">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:2px;">' +
      '<span style="font-size:13px;font-weight:700;color:#FFF;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(item.title) + '</span>' +
      '<span style="font-size:10.5px;color:#8E8E93;white-space:nowrap;flex-shrink:0;">' + esc(appLabel) + '</span>' +
      '</div>' +
      '<p style="margin:0;font-size:12.5px;line-height:1.4;color:#D1D1D6;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;">' + esc(displayBody) + '</p>' +
      '</div>' +
      '</div>';

    var toastEl = toastRoot.querySelector('#sm-active-toast');
    if (toastEl) {
      var startY = 0;
      var deltaY = 0;
      toastEl.addEventListener('pointerdown', function (e) {
        startY = e.clientY;
        deltaY = 0;
      });
      toastEl.addEventListener('pointermove', function (e) {
        if (!startY) return;
        deltaY = Math.min(0, e.clientY - startY);
        toastEl.style.transform = 'translateY(' + deltaY + 'px)';
        toastEl.style.opacity = String(Math.max(0.2, 1 + deltaY / 80));
      });
      toastEl.addEventListener('pointerup', function () {
        if (deltaY < -28) {
          toastRoot.innerHTML = '';
        } else {
          toastEl.style.transform = '';
          toastEl.style.opacity = '';
        }
        startY = 0;
      });
      toastEl.addEventListener('click', function () {
        if (Math.abs(deltaY) > 10) return;
        toastRoot.innerHTML = '';
        openCenter();
      });
    }

    bannerTimer = setTimeout(function () {
      if (toastRoot) toastRoot.innerHTML = '';
    }, 4500);
  }

  function renderPermissionModalHtml() {
    var loc = state.prefs.locale;
    var isEn = loc === 'en';
    var appLabel = isEn ? config.appNameEn : config.appName;
    var probe = probePermission();
    var goldCls = config.isBu02 ? ' gold' : '';

    if (probe.status === 'unsupported') {
      return (
        '<div class="sm-backdrop" data-act="backdrop"><div class="sm-card">' +
        '<div class="sm-grabber"></div>' +
        '<div class="sm-header">' +
        '<span class="sm-badge' + goldCls + '">' + esc(isEn ? 'In-App Alerts Active' : '站内实时提醒已就绪') + '</span>' +
        '<button type="button" class="sm-close" data-act="close" aria-label="Close">×</button>' +
        '</div>' +
        '<h2 class="sm-title">' + esc(isEn ? 'OS Push Unavailable Here' : '当前环境暂不支持系统弹窗') + '</h2>' +
        '<p class="sm-sub">' + esc(
          isEn
            ? 'This browser does not expose OS push permissions. Real-time in-app banners and your message center remain fully active.'
            : '当前浏览器环境暂不支持系统级通知授权，已为您保持站内顶部实时横幅与消息中心全天候可用。'
        ) + '</p>' +
        '<div class="sm-actions"><button type="button" class="sm-btn sm-btn-primary' + goldCls + '" data-act="close">' + esc(isEn ? 'Got It' : '我知道了') + '</button></div>' +
        '</div></div>'
      );
    }

    if (probe.status === 'denied') {
      var steps = getRecoverySteps(loc, appLabel);
      return (
        '<div class="sm-backdrop" data-act="backdrop"><div class="sm-card">' +
        '<div class="sm-grabber"></div>' +
        '<div class="sm-header">' +
        '<span class="sm-badge gold">' + esc(isEn ? 'Permission Blocked' : '通知权限已被拦截') + '</span>' +
        '<button type="button" class="sm-close" data-act="close" aria-label="Close">×</button>' +
        '</div>' +
        '<h2 class="sm-title">' + esc(isEn ? 'Re-enable Notifications in 3 Steps' : '3 步快速恢复推送通知') + '</h2>' +
        '<p class="sm-sub">' + esc(
          isEn
            ? 'System notifications for ' + appLabel + ' are currently blocked. Follow these steps:'
            : '由于系统或浏览器已关闭 ' + appLabel + ' 通知权限，请按以下步骤恢复：'
        ) + '</p>' +
        (state.permNotice ? '<div class="sm-inline-alert">' + esc(state.permNotice) + '</div>' : '') +
        '<div class="sm-list">' +
        steps.map(function (st, idx) {
          return '<div class="sm-row"><span class="sm-dot gold">' + (idx + 1) + '</span><span>' + esc(st) + '</span></div>';
        }).join('') +
        '</div>' +
        '<div class="sm-actions">' +
        '<button type="button" class="sm-btn sm-btn-secondary" data-act="close">' + esc(isEn ? 'Use Inbox Only' : '暂用站内消息') + '</button>' +
        '<button type="button" class="sm-btn sm-btn-primary' + goldCls + '" data-act="recheck-perm">' + esc(isEn ? 'Verify Status' : '我已开启，立即重检') + '</button>' +
        '</div>' +
        '</div></div>'
      );
    }

    var benefits = config.isBu02
      ? isEn
        ? [
            'Instant alerts for unrecognized device sign-ins and 2FA changes',
            'Real-time deposit, withdrawal, and treasury settlement updates',
            'Lock-screen privacy mask ON by default — strictly zero marketing spam',
          ]
        : [
            '异地新设备登录与 2FA 安全变更毫秒级预警',
            '资产变动、充提清算与财资生息实时到账提醒',
            '默认开启锁屏隐私脱敏，严格遵守 BU-02 隔离零营销骚扰',
          ]
      : isEn
      ? [
          'Instant alerts for direct messages, @mentions, and incoming calls',
          'Never miss likes, replies, SofaMusic drops, or order updates',
          'Built-in 23:00–08:00 quiet hours & one-tap lock-screen privacy mask',
        ]
      : [
          '好友私信、群聊 @我 与语音视频来电第一时间直达',
          '点赞评论、新歌首发、直播开播与订单物流进度不错过',
          '内置 23:00–08:00 夜间勿扰与锁屏隐藏详情，随时按分类开关',
        ];

    return (
      '<div class="sm-backdrop" data-act="backdrop"><div class="sm-card">' +
      '<div class="sm-grabber"></div>' +
      '<div class="sm-header">' +
      '<span class="sm-badge' + goldCls + '">' + esc(
        config.isBu02
          ? isEn ? 'BU-02 Isolated Security Alerts' : 'BU-02 独立合规安全提醒'
          : isEn ? 'Smart Push Alerts' : '实时推送提醒'
      ) + '</span>' +
      '<button type="button" class="sm-close" data-act="defer-perm" aria-label="Close">×</button>' +
      '</div>' +
      '<h2 class="sm-title">' + esc(
        config.isBu02
          ? isEn ? 'Real-Time Security Alerts for ' + appLabel : '开启 ' + appLabel + ' 资金与安全预警'
          : isEn ? 'Enable Notifications for ' + appLabel : '开启 ' + appLabel + ' 实时通知'
      ) + '</h2>' +
      '<p class="sm-sub">' + esc(
        config.isBu02
          ? isEn ? 'Protect your isolated financial cabin with instant security & settlement alerts.' : '资产变动与异地登录实时安全提醒，紧急预警可穿透夜间勿扰守护账户。'
          : isEn ? 'Stay connected without noise. Customize categories and quiet hours anytime.' : '重要消息第一时间送达，拒绝骚扰，支持按分类独立控制。'
      ) + '</p>' +
      (state.permNotice ? '<div class="sm-inline-alert">' + esc(state.permNotice) + '</div>' : '') +
      '<div class="sm-list">' +
      benefits.map(function (b, idx) {
        return '<div class="sm-row"><span class="sm-dot' + goldCls + '">' + (idx + 1) + '</span><span>' + esc(b) + '</span></div>';
      }).join('') +
      '</div>' +
      '<p class="sm-note">' + esc(
        isEn
          ? 'Clicking below will open your device notification prompt. You can mute categories or turn on privacy masking anytime.'
          : '点击下方按钮将唤起系统授权确认；您可以随时在消息中心按分类静音或开启锁屏脱敏。'
      ) + '</p>' +
      '<div class="sm-actions">' +
      '<button type="button" class="sm-btn sm-btn-secondary" data-act="defer-perm">' + esc(isEn ? 'Not Now' : '暂不开启') + '</button>' +
      '<button type="button" class="sm-btn sm-btn-primary' + goldCls + '" data-act="allow-perm">' + esc(isEn ? 'Enable Now' : '立即开启通知') + '</button>' +
      '</div>' +
      '</div></div>'
    );
  }

  function renderCenterModalHtml() {
    var loc = state.prefs.locale;
    var isEn = loc === 'en';
    var allowed = getAllowedDomains();
    var probe = probePermission();
    var unreadTotal = 0;
    var unreadByDom = {};
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].unread) {
        unreadTotal++;
        unreadByDom[state.items[i].domain] = (unreadByDom[state.items[i].domain] || 0) + 1;
      }
    }

    var filtered = state.items.filter(function (it) {
      return state.activeCenterDomain === 'ALL' || it.domain === state.activeCenterDomain;
    });

    var goldCls = config.isBu02 ? ' gold' : '';

    var tabsHtml =
      '<div class="sm-tabs">' +
      '<button type="button" class="sm-pill' + (state.activeCenterTab === 'inbox' && state.activeCenterDomain === 'ALL' ? ' active' : '') + '" data-act="filter-domain" data-domain="ALL">' +
      esc(isEn ? 'All' : '全部') + (unreadTotal > 0 ? ' (' + unreadTotal + ')' : '') +
      '</button>' +
      allowed.map(function (dId) {
        var meta = DOMAINS.filter(function (d) { return d.id === dId; })[0];
        var cnt = unreadByDom[dId] || 0;
        var active = state.activeCenterTab === 'inbox' && state.activeCenterDomain === dId ? ' active' : '';
        return '<button type="button" class="sm-pill' + active + '" data-act="filter-domain" data-domain="' + dId + '">' +
          esc(isEn ? meta.en : meta.zh) + (cnt > 0 ? ' · ' + cnt : '') + '</button>';
      }).join('') +
      '<button type="button" class="sm-pill' + (state.activeCenterTab === 'settings' ? ' active' : '') + '" data-act="tab-settings">' +
      esc(isEn ? 'Preferences' : '提醒设置') + '</button>' +
      '</div>';

    var bodyHtml = '';
    if (state.activeCenterTab === 'settings') {
      var permLabel =
        probe.status === 'granted'
          ? isEn ? 'Enabled' : '已开启'
          : probe.status === 'denied'
          ? isEn ? 'Blocked' : '已被拦截'
          : probe.status === 'unsupported'
          ? isEn ? 'In-App Only' : '仅站内可用'
          : isEn ? 'Not Enabled' : '未开启';

      bodyHtml =
        '<div class="sm-scroll">' +
        '<div class="sm-switch-row">' +
        '<div><div style="font-size:13.5px;font-weight:600;color:#FFF;">' + esc(isEn ? 'OS Push Permission' : '系统推送权限') + '</div>' +
        '<div style="font-size:11.5px;color:#8E8E93;">' + esc((isEn ? 'Status: ' : '当前状态：') + permLabel) + '</div></div>' +
        '<button type="button" class="sm-pill active" data-act="open-perm">' + esc(probe.status === 'granted' ? (isEn ? 'Granted' : '已开启') : (isEn ? 'Configure' : '去开启')) + '</button>' +
        '</div>' +
        '<div class="sm-switch-row">' +
        '<div><div style="font-size:13.5px;font-weight:600;color:#FFF;">' + esc(isEn ? 'Lock-Screen Privacy Mask' : '锁屏隐藏消息详情') + '</div>' +
        '<div style="font-size:11.5px;color:#8E8E93;">' + esc(isEn ? 'Hide names, amounts & previews on lock screen' : '开启后锁屏仅显示「你收到一条新消息」等脱敏文案') + '</div></div>' +
        '<button type="button" class="sm-switch' + (state.prefs.privacyLockscreen ? ' on' : '') + '" data-act="toggle-privacy" aria-label="Toggle privacy mask"></button>' +
        '</div>' +
        '<div class="sm-switch-row">' +
        '<div><div style="font-size:13.5px;font-weight:600;color:#FFF;">' + esc(isEn ? 'Quiet Hours (23:00–08:00)' : '夜间勿扰时段（23:00–08:00）') + '</div>' +
        '<div style="font-size:11.5px;color:#8E8E93;">' + esc(isEn ? 'Only critical alerts bypass quiet hours' : '仅紧急来电、风控安全与排号到号可穿透勿扰') + '</div></div>' +
        '<button type="button" class="sm-switch' + (state.prefs.quietHours.enabled ? ' on' : '') + '" data-act="toggle-quiet" aria-label="Toggle quiet hours"></button>' +
        '</div>' +
        allowed.map(function (dId) {
          var meta = DOMAINS.filter(function (d) { return d.id === dId; })[0];
          var isOn = state.prefs.domains[dId] !== false;
          return '<div class="sm-switch-row">' +
            '<div style="font-size:13px;font-weight:500;color:#E5E5EA;">' + esc(isEn ? meta.en : meta.zh) + '</div>' +
            '<button type="button" class="sm-switch' + (isOn ? ' on' : '') + '" data-act="toggle-domain" data-domain="' + dId + '" aria-label="Toggle domain"></button>' +
            '</div>';
        }).join('') +
        '</div>';
    } else {
      bodyHtml =
        '<div class="sm-scroll">' +
        (filtered.length === 0
          ? '<div style="text-align:center;padding:42px 16px;color:#8E8E93;font-size:13px;">' +
            esc(isEn ? 'No notifications in this category yet. Try sending a live self-test below.' : '当前分类暂无消息，可点击下方「发送测试通知」体验真实触达效果。') +
            '</div>'
          : filtered.map(function (it) {
              var text = state.prefs.privacyLockscreen ? it.maskedBody : it.body;
              return (
                '<div class="sm-item' + (it.unread ? ' unread' : '') + '" data-act="read-item" data-id="' + esc(it.id) + '">' +
                '<div class="sm-item-top">' +
                '<div class="sm-item-title">' +
                (it.unread ? '<span class="sm-unread-dot"></span>' : '') +
                '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(it.title) + '</span>' +
                (it.aggregatedCount > 1 ? '<span class="sm-agg">×' + it.aggregatedCount + '</span>' : '') +
                '</div>' +
                '<span class="sm-time">' + esc(formatRelTime(it.updatedAt, loc)) + '</span>' +
                '</div>' +
                '<p class="sm-item-body">' + esc(text) + '</p>' +
                '</div>'
              );
            }).join('')) +
        '</div>';
    }

    return (
      '<div class="sm-backdrop" data-act="backdrop"><div class="sm-card wide">' +
      '<div class="sm-grabber"></div>' +
      '<div class="sm-header">' +
      '<div style="display:flex;align-items:center;gap:8px;min-width:0;">' +
      '<span style="font-size:16px;font-weight:700;color:#FFF;white-space:nowrap;">' + esc(isEn ? 'Notifications' : '消息与通知中心') + '</span>' +
      (config.isBu02 ? '<span class="sm-badge gold">BU-02</span>' : '') +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:6px;">' +
      '<button type="button" class="sm-pill" data-act="mark-all-read">' + esc(isEn ? 'Read All' : '全部已读') + '</button>' +
      '<button type="button" class="sm-close" data-act="close" aria-label="Close">×</button>' +
      '</div>' +
      '</div>' +
      tabsHtml +
      bodyHtml +
      '<div class="sm-actions" style="margin-top:12px;">' +
      '<button type="button" class="sm-btn sm-btn-secondary" data-act="open-perm">' + esc(isEn ? 'Push Permission' : '推送权限') + '</button>' +
      '<button type="button" class="sm-btn sm-btn-primary' + goldCls + '" data-act="send-test">' + esc(isEn ? 'Send Test Alert' : '发送测试通知') + '</button>' +
      '</div>' +
      '</div></div>'
    );
  }

  function renderShadow() {
    var root = ensureShadow();
    if (!root) return;
    var modalRoot = root.getElementById ? root.getElementById('sm-modal-root') : root.querySelector('#sm-modal-root');
    if (!modalRoot) return;
    if (!state.activeModal) {
      modalRoot.innerHTML = '';
      return;
    }
    modalRoot.innerHTML =
      state.activeModal === 'permission' ? renderPermissionModalHtml() : renderCenterModalHtml();
    bindShadowEvents(modalRoot);
  }

  function bindShadowEvents(container) {
    container.onclick = function (e) {
      var target = e.target;
      while (target && target !== container && (!target.getAttribute || !target.getAttribute('data-act'))) {
        target = target.parentNode;
      }
      if (!target || !target.getAttribute) return;
      var act = target.getAttribute('data-act');
      if (act === 'backdrop' && e.target !== target) return;

      if (act === 'close' || act === 'backdrop') {
        state.activeModal = null;
        state.permNotice = '';
        renderShadow();
        return;
      }

      if (act === 'defer-perm') {
        state.promptState.deferCount += 1;
        state.promptState.cooldownUntil = Date.now() + DEFER_COOLDOWN_MS;
        state.promptState.lastPromptedAt = Date.now();
        state.promptState.passiveBannerOnly = state.promptState.deferCount >= MAX_SOFT_PROMPTS;
        savePromptState();
        recordCrossModalLock();
        reportPushMetric('DEFERRED');
        state.activeModal = null;
        state.permNotice = '';
        renderShadow();
        return;
      }

      if (act === 'allow-perm') {
        recordCrossModalLock();
        requestRealPermission().then(function (res) {
          var loc = state.prefs.locale;
          if (res.granted) {
            reportPushMetric('GRANTED');
            state.activeModal = null;
            state.permNotice = '';
            renderShadow();
            pushNotification(
              config.isBu02 ? 'finsec.kyc_status' : 'system.announcement',
              config.isBu02
                ? { status: loc === 'en' ? 'Real-time security push alerts enabled' : '实时资金与安全推送提醒已开启' }
                : { title: loc === 'en' ? 'Push notifications are now enabled!' : '实时推送通知已成功开启！' },
              { forceBanner: true }
            );
          } else {
            if (res.status === 'denied') reportPushMetric('DENIED');
            else reportPushMetric('DEFERRED');
            state.permNotice =
              loc === 'en'
                ? 'Permission was not granted. Follow the recovery steps if blocked.'
                : '系统通知权限未获授权，若已被拦截请按下方步骤开启。';
            renderShadow();
          }
        });
        return;
      }

      if (act === 'recheck-perm') {
        var nextProbe = probePermission();
        var loc2 = state.prefs.locale;
        if (nextProbe.status === 'granted') {
          reportPushMetric('GRANTED');
          state.activeModal = null;
          state.permNotice = '';
          renderShadow();
        } else {
          state.permNotice =
            loc2 === 'en'
              ? 'Still blocked by browser/OS. Please toggle Notifications to Allow and try again.'
              : '检测到系统权限仍处于拦截状态，请在设置中切换为「允许」后再点重检。';
          renderShadow();
        }
        return;
      }

      if (act === 'filter-domain') {
        state.activeCenterTab = 'inbox';
        state.activeCenterDomain = target.getAttribute('data-domain') || 'ALL';
        renderShadow();
        return;
      }

      if (act === 'tab-settings') {
        state.activeCenterTab = 'settings';
        renderShadow();
        return;
      }

      if (act === 'mark-all-read') {
        markAllRead();
        renderShadow();
        return;
      }

      if (act === 'read-item') {
        markRead(target.getAttribute('data-id'));
        renderShadow();
        return;
      }

      if (act === 'toggle-privacy') {
        state.prefs.privacyLockscreen = !state.prefs.privacyLockscreen;
        savePrefs();
        renderShadow();
        return;
      }

      if (act === 'toggle-quiet') {
        state.prefs.quietHours.enabled = !state.prefs.quietHours.enabled;
        savePrefs();
        renderShadow();
        return;
      }

      if (act === 'toggle-domain') {
        var dom = target.getAttribute('data-domain');
        if (dom && isDomainAllowed(dom)) {
          state.prefs.domains[dom] = state.prefs.domains[dom] === false ? true : false;
          savePrefs();
          renderShadow();
        }
        return;
      }

      if (act === 'open-perm') {
        requestPermissionWithModal({ manual: true });
        return;
      }

      if (act === 'send-test') {
        var loc3 = state.prefs.locale;
        if (config.isBu02) {
          pushNotification(
            'finsec.deposit_withdraw_settled',
            {
              direction: loc3 === 'en' ? 'Settlement Test' : '清算自测入账',
              amount: '100.00',
              currency: 'USDF',
              refTail: '8824',
            },
            { forceBanner: true }
          );
        } else {
          pushNotification(
            'creator.new_music_drop',
            {
              artist: loc3 === 'en' ? 'SofaMusic Lab' : '沙发音乐实验室',
              title: loc3 === 'en' ? 'Midnight Glass (Lossless)' : '午夜流光（无损母带）',
            },
            { forceBanner: true }
          );
        }
        state.activeCenterTab = 'inbox';
        renderShadow();
      }
    };
  }

  /* =========================================================================
   * 6. Public API (`window.ShineMightNotifications`)
   * ========================================================================= */
  function requestPermissionWithModal(opts) {
    var options = opts || {};
    var manual = Boolean(options.manual);
    var now = Date.now();
    var probe = probePermission();

    if (probe.status === 'granted') {
      return { opened: false, reason: 'already_granted', permission: 'granted' };
    }

    if (!manual) {
      if (probe.status === 'denied' || probe.status === 'unsupported') {
        return { opened: false, reason: probe.status, permission: probe.status };
      }
      if (state.promptState.passiveBannerOnly || state.promptState.deferCount >= MAX_SOFT_PROMPTS) {
        return { opened: false, reason: 'max_prompts_reached', permission: probe.status };
      }
      if (state.promptState.cooldownUntil > now) {
        return { opened: false, reason: 'cooldown_active', permission: probe.status };
      }
      var lock = readCrossModalLock();
      if (lock) {
        if (lock.sessionId && lock.sessionId === getSessionId()) {
          return { opened: false, reason: 'cross_modal_same_session', permission: probe.status };
        }
        if (typeof lock.shownAt === 'number' && now - lock.shownAt < CROSS_MODAL_LOCK_MS) {
          return { opened: false, reason: 'cross_modal_24h_lock', permission: probe.status };
        }
      }
    }

    state.activeModal = 'permission';
    state.permNotice = '';
    recordCrossModalLock();
    reportPushMetric('PRIMED');
    renderShadow();
    return { opened: true, reason: manual ? 'manual_trigger' : 'eligible_auto', permission: probe.status };
  }

  function openCenter(opts) {
    var options = opts || {};
    state.activeModal = 'center';
    state.activeCenterTab = options.tab === 'settings' ? 'settings' : 'inbox';
    if (options.domain && (options.domain === 'ALL' || isDomainAllowed(options.domain))) {
      state.activeCenterDomain = options.domain;
    }
    renderShadow();
  }

  function closeModal() {
    state.activeModal = null;
    state.permNotice = '';
    renderShadow();
  }

  function markRead(id) {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id === id) state.items[i].unread = false;
    }
    saveInbox();
  }

  function markAllRead(domainId) {
    for (var i = 0; i < state.items.length; i++) {
      if (!domainId || state.items[i].domain === domainId) {
        state.items[i].unread = false;
      }
    }
    saveInbox();
  }

  function setPreferences(patch) {
    if (!patch || typeof patch !== 'object') return state.prefs;
    if (patch.locale === 'zh' || patch.locale === 'en') setLocale(patch.locale);
    if (typeof patch.privacyLockscreen === 'boolean') state.prefs.privacyLockscreen = patch.privacyLockscreen;
    if (patch.quietHours && typeof patch.quietHours === 'object') {
      state.prefs.quietHours = Object.assign({}, state.prefs.quietHours, patch.quietHours);
    }
    if (patch.domains && typeof patch.domains === 'object') {
      var allowed = getAllowedDomains();
      for (var i = 0; i < allowed.length; i++) {
        var d = allowed[i];
        if (typeof patch.domains[d] === 'boolean') state.prefs.domains[d] = patch.domains[d];
      }
    }
    savePrefs();
    if (state.activeModal) renderShadow();
    return Object.assign({}, state.prefs);
  }

  function setLocale(loc) {
    var next = loc === 'en' ? 'en' : 'zh';
    state.prefs.locale = next;
    for (var i = 0; i < state.items.length; i++) {
      var it = state.items[i];
      var r1 = renderCopy(it.type, next, it.vars || {}, it.aggregatedCount || 1, false);
      var r2 = renderCopy(it.type, next, it.vars || {}, it.aggregatedCount || 1, true);
      if (r1 && r2) {
        it.title = r1.title;
        it.body = r1.body;
        it.maskedBody = r2.body;
      }
    }
    savePrefs();
    saveInbox();
    if (state.activeModal) renderShadow();
    return next;
  }

  function getTaxonomy() {
    var allowed = getAllowedDomains();
    var types = Object.keys(RAW_SPECS).map(function (id) {
      var s = RAW_SPECS[id];
      return {
        id: id,
        domain: s[0],
        priority: s[1],
        quietHoursBypass: s[6] === 1,
        allowedInCurrentSite: allowed.indexOf(s[0]) !== -1,
      };
    });
    return {
      domains: DOMAINS.slice(),
      allowedDomains: allowed,
      types: types,
    };
  }

  function getState() {
    var unread = 0;
    for (var i = 0; i < state.items.length; i++) if (state.items[i].unread) unread++;
    return {
      config: Object.assign({}, config),
      storageNamespace: storageNamespace,
      permission: probePermission(),
      preferences: Object.assign({}, state.prefs),
      promptState: Object.assign({}, state.promptState),
      unreadCount: unread,
      items: state.items.slice(),
    };
  }

  // Declarative DOM & CustomEvent wiring
  document.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== document.body && el.getAttribute) {
      if (el.hasAttribute('data-sm-notif-center')) {
        e.preventDefault();
        openCenter();
        return;
      }
      if (el.hasAttribute('data-sm-notif-permission')) {
        e.preventDefault();
        requestPermissionWithModal({ manual: true });
        return;
      }
      el = el.parentNode;
    }
  });

  window.addEventListener('sm:open-notifications', function (e) {
    openCenter(e && e.detail ? e.detail : {});
  });
  window.addEventListener('sm:request-push-permission', function (e) {
    requestPermissionWithModal(Object.assign({ manual: true }, e && e.detail ? e.detail : {}));
  });

  fetchLiveConsoleConfig(false);

  window.ShineMightNotifications = {
    requestPermissionWithModal: requestPermissionWithModal,
    push: pushNotification,
    openCenter: openCenter,
    closeModal: closeModal,
    getState: getState,
    getTaxonomy: getTaxonomy,
    setPreferences: setPreferences,
    markAllRead: markAllRead,
    markRead: markRead,
    setLocale: setLocale,
    probePermission: probePermission,
    refreshLiveConfig: function () { fetchLiveConsoleConfig(true); },
    getConfig: function () { return Object.assign({}, config); },
  };
})();

const coinImage = 'assets/lucky/paw-coin.webp';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function image(src, className, alt, size) {
  const node = element('img', className);
  node.src = src;
  node.alt = alt;
  node.width = size;
  node.height = size;
  return node;
}

export function mountLeaderboard({ photos, breeds, onPreview, onVote, onDownload, onRefresh }) {
  const catalog = photos.filter(photo => !photo.withdrawn);
  const breedNames = new Map(breeds.map(breed => [breed.id, breed.name]));
  const section = element('section', 'ranking-view');
  section.id = 'leaderboard-view';
  section.hidden = true;
  section.setAttribute('aria-labelledby', 'ranking-title');

  const hero = element('div', 'ranking-hero');
  const frame = element('div', 'ranking-frame');
  frame.setAttribute('aria-hidden', 'true');
  const heroInner = element('div', 'ranking-hero-inner');
  const navigation = element('div', 'ranking-navigation');
  const back = element('a', 'ranking-back', '← 返回头像馆');
  back.href = './#gallery';
  const refresh = element('button', 'ranking-refresh', '刷新旺财榜 ↻');
  refresh.id = 'ranking-refresh';
  refresh.type = 'button';
  navigation.append(back, refresh);

  const heading = element('header', 'ranking-heading');
  const kicker = element('p', 'ranking-kicker', 'BOOP ATLAS · THE WANGCAI HONOURS');
  const title = element('h1', 'ranking-title', '旺财榜');
  title.id = 'ranking-title';
  const seal = element('span', 'ranking-seal', '众望');
  seal.setAttribute('aria-hidden', 'true');
  const headingTitle = element('div', 'ranking-title-line');
  headingTitle.append(seal, title);
  const subtitle = element('p', 'ranking-subtitle', '每张旺票，都是一份认真喜欢。');
  const championship = element('p', 'ranking-championship');
  const ceremony = element('button', 'ranking-ceremony', '看旺财大典');
  ceremony.type = 'button';
  ceremony.id = 'ranking-ceremony';
  ceremony.append(element('span', '', ' ✧'));
  heading.append(kicker, headingTitle, subtitle, championship, ceremony);

  const status = element('p', 'ranking-status', '正在读取全站真实旺票…');
  status.id = 'ranking-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const stage = element('div', 'ranking-stage');
  stage.setAttribute('aria-label', '领先旺友');
  const stageNote = element('p', 'ranking-stage-note');
  heroInner.append(navigation, heading, stage, stageNote, status);
  hero.append(frame, heroInner);

  const ledger = element('div', 'ranking-ledger');
  const ledgerHeading = element('div', 'ranking-ledger-heading');
  const ledgerHeadingCopy = element('div');
  ledgerHeadingCopy.append(element('p', 'ranking-ledger-kicker', '有票入榜 · 同票同名次'), element('h2', '', '旺友全榜'));
  const ledgerSummary = element('p', 'ranking-ledger-summary');
  ledgerHeading.append(ledgerHeadingCopy, ledgerSummary);
  const list = element('ol', 'ranking-list');
  list.setAttribute('aria-label', '按真实旺票排列的完整榜单');
  const bottom = element('p', 'ranking-bottom-note', '每个匿名浏览器对每张头像最多一票，可撤回。仅正票数头像上榜；票数相同时保留目录顺序，并列按 1、1、3 计算名次。');
  const galleryLink = element('a', 'ranking-bottom-link', '去头像馆，发现下一位旺友 ↗');
  galleryLink.href = './#gallery';
  ledger.append(ledgerHeading, list, bottom, galleryLink);
  section.append(hero, ledger);
  document.querySelector('main').append(section);

  let currentStats = null;
  let currentVotes = new Set();
  let currentPending = new Set();
  let currentError = null;
  let ranked = [];
  let refreshing = false;
  const focusTargets = new Map();

  const label = photo => `${breedNames.get(photo.breedId)} · ${photo.title}`;

  function rankName(entry, ties) {
    return `${ties.get(entry.rank) > 1 ? '并列' : ''}第 ${entry.rank} 名`;
  }

  function keyed(node, surface, photo, action) {
    const key = `${surface}:${photo.id}:${action}`;
    node.dataset.rankingKey = key;
    focusTargets.set(key, node);
    return node;
  }

  function previewButton(entry, surface) {
    const button = keyed(element('button', 'ranking-portrait'), surface, entry.photo, 'preview');
    button.type = 'button';
    button.setAttribute('aria-label', `预览${label(entry.photo)}`);
    const portrait = image(`assets/thumbs/${entry.photo.id}.webp`, '', label(entry.photo), 400);
    portrait.loading = 'lazy';
    portrait.decoding = 'async';
    button.append(portrait);
    button.addEventListener('click', () => onPreview(entry.photo.id));
    return button;
  }

  function actions(entry, surface) {
    const group = element('div', 'ranking-actions');
    const voted = currentVotes.has(entry.photo.id);
    const pending = currentPending.has(entry.photo.id);
    const vote = keyed(element('button', 'ranking-vote'), surface, entry.photo, 'vote');
    vote.type = 'button';
    vote.dataset.rankingVote = entry.photo.id;
    vote.setAttribute('aria-pressed', String(voted));
    vote.setAttribute('aria-disabled', String(pending));
    vote.setAttribute('aria-busy', String(pending));
    vote.setAttribute('aria-label', `${pending ? '正在处理' : voted ? '撤回' : '投'}${label(entry.photo)}的旺票`);
    vote.append(image(coinImage, '', '', 18), element('span', '', pending ? '处理中' : voted ? '撤回旺票' : '投旺票'));
    vote.addEventListener('click', () => {
      if (!currentPending.has(entry.photo.id)) onVote(entry.photo.id, vote);
    });
    const download = keyed(element('a', 'ranking-download', '下载头像 ↓'), surface, entry.photo, 'download');
    download.href = `assets/jpg/${entry.photo.id}.jpg`;
    download.download = `${entry.photo.id}-${label(entry.photo)}.jpg`;
    download.addEventListener('click', event => onDownload(entry.photo.id, event));
    group.append(vote, download);
    return group;
  }

  function leader(entry, index, ties) {
    const card = element('article', 'ranking-leader');
    card.dataset.rank = entry.rank;
    card.dataset.rankedId = entry.photo.id;
    card.dataset.position = index;
    card.classList.toggle('is-champion', entry.rank === 1);
    const honor = element('p', 'ranking-honor', rankName(entry, ties));
    const portrait = previewButton(entry, 'podium');
    const wreath = element('div', 'ranking-wreath');
    wreath.append(portrait, image(coinImage, 'ranking-medallion', '', 48));
    const name = element('h2', 'ranking-leader-name', breedNames.get(entry.photo.breedId));
    const caption = element('p', 'ranking-leader-caption', entry.photo.title);
    const pedestal = element('div', 'ranking-pedestal');
    const count = element('p', 'ranking-leader-votes');
    count.append(element('strong', '', entry.votes.toLocaleString()), element('span', '', ' 张旺票'));
    const downloads = element('p', 'ranking-leader-downloads', `${entry.downloads.toLocaleString()} 次下载发起`);
    pedestal.append(count, downloads, actions(entry, 'podium'));
    card.append(honor, wreath, name, caption, pedestal);
    return card;
  }

  function row(entry, ties) {
    const item = element('li', 'ranking-row');
    item.value = entry.rank;
    item.dataset.photoId = entry.photo.id;
    item.dataset.rankedId = entry.photo.id;
    item.dataset.rank = entry.rank;
    const place = element('span', 'ranking-place');
    place.append(element('b', '', String(entry.rank)), element('small', '', ties.get(entry.rank) > 1 ? '并列' : '名'));
    const copy = element('div', 'ranking-row-copy');
    copy.append(element('strong', '', breedNames.get(entry.photo.breedId)), element('span', '', entry.photo.title));
    const votes = element('div', 'ranking-row-votes');
    votes.append(element('b', '', entry.votes.toLocaleString()), element('span', '', ' 张旺票'));
    const downloads = element('div', 'ranking-row-downloads');
    downloads.append(element('b', '', entry.downloads.toLocaleString()), element('span', '', ' 次下载发起'));
    item.append(place, previewButton(entry, 'list'), copy, votes, downloads, actions(entry, 'list'));
    return item;
  }

  function vacantStage(mode, message) {
    const empty = element('div', `ranking-vacant ranking-vacant-${mode}`);
    const coin = image(coinImage, '', '', 84);
    const caption = element('p', '', mode === 'empty' ? '虚位以待，旺友将至。' : mode === 'error' ? '金榜暂歇，旺气不散。' : '好旺友，值得认真等一等。');
    const detail = element('p', 'ranking-vacant-detail', message);
    empty.append(coin, caption, detail);
    if (mode === 'empty') {
      const browse = element('a', 'ranking-vacant-link', '去挑一只，送出第一张旺票 ↗');
      browse.href = './#gallery';
      empty.append(browse);
    }
    stage.append(empty);
  }

  function render() {
    const active = document.activeElement;
    const bookmark = section.contains(active) ? active.dataset.rankingKey : null;
    const previousIndex = bookmark ? ranked.findIndex(entry => bookmark.split(':')[1] === entry.photo.id) : -1;
    focusTargets.clear();
    stage.replaceChildren();
    list.replaceChildren();
    ranked = [];
    section.setAttribute('aria-busy', String(!currentStats && !currentError));
    ledger.hidden = !currentStats || Boolean(currentError);
    stageNote.textContent = '';
    championship.textContent = '';
    status.classList.toggle('is-error', Boolean(currentError));

    if (currentError) {
      vacantStage('error', '当前票数未能确认，不以零票代替。请刷新重试，头像馆仍可正常浏览和下载。');
      status.textContent = currentError;
    } else if (!currentStats) {
      vacantStage('loading', '正在读取全站公共票数，榜单不会预填冠军。');
      status.textContent = '正在读取全站真实旺票…';
    } else {
      const ordered = catalog.map((photo, index) => ({ photo, index, ...currentStats.photos[photo.id] }))
        .filter(entry => entry.votes > 0)
        .sort((a, b) => b.votes - a.votes || a.index - b.index);
      ranked = ordered.map((entry, index) => ({ ...entry, rank: index && entry.votes === ordered[index - 1].votes ? 0 : index + 1 }));
      ranked.forEach((entry, index) => { if (!entry.rank) entry.rank = ranked[index - 1].rank; });
      const ties = new Map();
      ranked.forEach(entry => ties.set(entry.rank, (ties.get(entry.rank) || 0) + 1));
      const sumVotes = ranked.reduce((sum, entry) => sum + entry.votes, 0);
      ledgerSummary.textContent = `${ranked.length.toLocaleString()} 位旺友 · ${sumVotes.toLocaleString()} 张榜内旺票`;
      if (!ranked.length) {
        ledger.hidden = true;
        vacantStage('empty', '还没有头像收到公开旺票。你的一票，才能让真正的旺友上榜。');
        championship.textContent = '第一份喜欢，正在等你。';
      } else {
        stage.dataset.leaders = Math.min(ranked.length, 3);
        const champions = ties.get(1);
        stage.dataset.uniqueChampion = String(champions === 1);
        championship.textContent = champions > 1 ? `${champions} 位旺友并列榜首 · 同票同名次` : `${breedNames.get(ranked[0].photo.breedId)}领衔 · 众望所归的鼻尖`;
        stage.append(...ranked.slice(0, 3).map((entry, index) => leader(entry, index, ties)));
        stageNote.textContent = ranked.length > 3 ? '先看三位领先旺友，完整名次都在下方。同票保留同一名次。' : '一票也是认真喜欢。榜上每个名次，都来自真实旺票。';
        list.append(...ranked.map(entry => row(entry, ties)));
      }
      const since = currentStats.startedAt ? `自 ${new Date(currentStats.startedAt).toLocaleDateString('zh-CN')} 起统计` : '来自全站公共统计';
      status.textContent = refreshing ? '正在刷新真实旺票，当前展示上次读取的榜单。' : `${since} · 下载仅计主动发起次数 · 点击刷新获取最新榜单`;
    }

    if (bookmark) {
      const surface = bookmark.split(':')[0];
      const next = ranked[Math.min(previousIndex, ranked.length - 1)];
      const target = focusTargets.get(bookmark) || (next && focusTargets.get(`${surface}:${next.photo.id}:vote`)) || refresh;
      target.focus({ preventScroll: true });
    }
  }

  refresh.addEventListener('click', async () => {
    if (refreshing) return;
    refreshing = true;
    refresh.setAttribute('aria-disabled', 'true');
    refresh.setAttribute('aria-busy', 'true');
    refresh.textContent = '正在刷新…';
    status.textContent = '正在读取最新公共票数…';
    try {
      await onRefresh();
    } catch (error) {
      currentError = error.message || '旺财榜暂时未能连接，请稍后刷新。';
      render();
    } finally {
      refreshing = false;
      refresh.setAttribute('aria-disabled', 'false');
      refresh.setAttribute('aria-busy', 'false');
      refresh.textContent = '刷新旺财榜 ↻';
      if (!currentError && currentStats) status.textContent = '已重新读取公共榜单 · 同票同名次，只有真实旺票才能入榜';
    }
  });

  render();
  return {
    update(stats, myVotes = new Set(), pendingVotes = new Set(), errorMessage = null) {
      currentStats = stats;
      currentVotes = myVotes;
      currentPending = pendingVotes;
      currentError = errorMessage;
      render();
    },
    setActive(active) {
      section.hidden = !active;
    },
  };
}

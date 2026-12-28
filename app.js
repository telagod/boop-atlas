import { breeds, photos } from './catalog.js';
import { API_BASE } from './config.js';
import { playLucky, setEffectsEnabled, cancelEffects } from './effects.js';
import { mountLeaderboard } from './leaderboard.js';
import { mountCeremony } from './ceremony.js';
import { mountBlessings } from './blessings.js';

const $ = (selector) => document.querySelector(selector);
const breedMap = new Map(breeds.map(breed => [breed.id, breed]));
const photoMap = new Map(photos.map(photo => [photo.id, photo]));
const collection = photos.filter(photo => !photo.withdrawn).sort((a, b) => (a.source === 'community') - (b.source === 'community') || a.id.split('-').at(-1).localeCompare(b.id.split('-').at(-1)) || a.breedId.localeCompare(b.breedId));
const grid = $('#photo-grid');
const dialog = $('#preview');
const search = $('#search');
const breedSelect = $('#breed');
const storageKey = 'boop-atlas-favorites';
let favorites = new Set();
let onlyFavorites = false;
let shape = 'square';
let visiblePhotos = collection;
let previewPhotos = [];
let previewIndex = 0;
let heroIndex = 0;
let returnFocus;
let scrollPosition = 0;
let toastTimer;
let publicStats = null;
let myVotes = new Set();
const pendingVotes = new Set();
let voterId;
let effectsEnabled = true;
let poemIndex = 0;
const downloadIntents = new Map();
let rankingView;
let ceremonyView;
let blessingsView;
let rankingActive = new URLSearchParams(location.search).get('view') === 'ranking';
let publicError = null;
const poems = [
  { title: '迎财', lines: ['小犬衔春入户来，金铃一响杏花开。', '今朝借得汪汪意，替君迎福又招财。'] },
  { title: '开市', lines: ['小铺晨开挂彩绸，绒团端坐柜台头。', '客来先递三分笑，满巷春光一袋收。'] },
  { title: '守财', lines: ['月照金铃桂子香，花斑小犬守钱囊。', '今宵只许春风过，莫让铜钱翻出墙。'] },
];

function toast(message) {
  const element = $('#toast');
  (document.querySelector('dialog[open]') || document.body).append(element);
  element.textContent = message;
  element.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('visible'), 3200);
}

try {
  const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (!Array.isArray(stored)) throw new TypeError('Invalid favorites');
  favorites = new Set(stored.filter(id => photoMap.has(id)));
} catch {
  toast('本机收藏暂时无法读取，本次仍可挑选和收藏。');
}

for (const breed of breeds) {
  const option = document.createElement('option');
  option.value = breed.id;
  option.textContent = `${breed.id} · ${breed.name}`;
  breedSelect.append(option);
}

function photoLabel(photo) {
  return `${breedMap.get(photo.breedId).name} · ${photo.title}`;
}

function setShape(value) {
  shape = value;
  grid.classList.toggle('circle', value === 'circle');
  $('#preview-image-wrap').classList.toggle('circle', value === 'circle');
  document.querySelectorAll('[data-shape]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.shape === value));
  });
}

function updateFavoriteButtons() {
  $('#favorites-count').textContent = favorites.size;
  document.querySelectorAll('.card-save').forEach(button => {
    const saved = favorites.has(button.dataset.id);
    button.setAttribute('aria-pressed', String(saved));
    button.setAttribute('aria-label', `${saved ? '取消收藏' : '收藏'}${photoLabel(photoMap.get(button.dataset.id))}`);
    button.textContent = saved ? '♥' : '♡';
  });
  if (dialog.open) {
    const saved = favorites.has(previewPhotos[previewIndex].id);
    $('#save-photo').setAttribute('aria-pressed', String(saved));
    $('#save-photo').textContent = saved ? '♥ 已收藏 · 点击取消' : '♡ 收藏这张';
  }
}

function toggleFavorite(id) {
  const focusedCardIndex = !dialog.open && document.activeElement.classList.contains('card-save')
    ? visiblePhotos.findIndex(photo => photo.id === id) : -1;
  const adding = !favorites.has(id);
  if (adding) favorites.add(id);
  else favorites.delete(id);
  let message = adding ? '已收藏，喜欢的鼻尖留在这里。' : '已取消收藏。';
  try {
    localStorage.setItem(storageKey, JSON.stringify([...favorites]));
  } catch {
    message = '收藏已更新；浏览器未允许保存，仅本次有效。';
  }
  if (onlyFavorites) {
    renderGallery();
    if (focusedCardIndex >= 0) {
      const buttons = grid.querySelectorAll('.card-save');
      (buttons[Math.min(focusedCardIndex, buttons.length - 1)] || $('#favorites-filter')).focus({ preventScroll: true });
    }
  }
  updateFavoriteButtons();
  toast(message);
}

function createCard(photo) {
  const breed = breedMap.get(photo.breedId);
  const card = document.createElement('article');
  card.className = 'photo-card';
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'photo-open';
  open.dataset.id = photo.id;
  open.setAttribute('aria-label', `预览${photoLabel(photo)}`);
  open.innerHTML = '<div class="photo-image"><img width="400" height="400" loading="lazy" decoding="async" alt=""></div><span class="photo-caption"><strong></strong><small></small></span><span class="photo-title"></span>';
  open.querySelector('img').src = `assets/thumbs/${photo.id}.webp`;
  open.querySelector('img').alt = photoLabel(photo);
  open.querySelector('strong').textContent = breed.name;
  open.querySelector('small').textContent = photo.id;
  open.querySelector('.photo-title').textContent = photo.title;
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'card-save';
  save.dataset.id = photo.id;
  const voteRow = document.createElement('div');
  voteRow.className = 'card-vote-row';
  voteRow.innerHTML = `<button class="card-vote" type="button" data-vote-id="${photo.id}" aria-pressed="false"><img src="assets/lucky/paw-coin.webp" width="16" height="16" alt=""><span data-vote-label>投旺票</span><b data-votes="${photo.id}">—</b></button><span class="card-downloads" aria-label="公开下载发起数">↓ <span data-downloads="${photo.id}">—</span></span>`;
  card.append(open, save, voteRow);
  return card;
}

function renderGallery() {
  const query = search.value.trim().toLocaleLowerCase();
  const terms = query.split(/\s+/).filter(Boolean);
  visiblePhotos = collection.filter(photo => {
    const breed = breedMap.get(photo.breedId);
    const text = `${breed.name} ${breed.aliases} ${photo.title} ${photo.id}`.toLocaleLowerCase();
    return (!breedSelect.value || photo.breedId === breedSelect.value)
      && (!onlyFavorites || favorites.has(photo.id))
      && terms.every(term => text.includes(term));
  });
  const sort = $('#sort-order').value;
  if (publicStats && sort !== 'default') {
    visiblePhotos.sort((a, b) => publicStats.photos[b.id][sort] - publicStats.photos[a.id][sort]);
  }
  $('#ranking-note').textContent = sort === 'default' ? '每一只，都值得被看见。' : !publicStats ? '统计未就绪，暂按原顺序展示。' : visiblePhotos.some(photo => publicStats.photos[photo.id][sort] > 0) ? '真实累计数降序 · 同分保持犬种交错' : '还没有热度，一起给旺友投出第一票。';
  grid.replaceChildren(...visiblePhotos.map(createCard));
  const breedCount = new Set(visiblePhotos.map(photo => photo.breedId)).size;
  $('#results-info').textContent = `${visiblePhotos.length} 张头像 · ${breedCount} 个犬种${onlyFavorites ? ' · 我的收藏' : ' · 点开，把鼻尖凑近一点'}`;
  $('#empty-state').hidden = visiblePhotos.length > 0;
  $('#collection-end').hidden = visiblePhotos.length === 0;
  $('#random-photo').disabled = visiblePhotos.length === 0;
  const emptyFavorites = onlyFavorites && favorites.size === 0;
  $('#empty-title').textContent = emptyFavorites ? '给喜欢的鼻尖，留一颗心。' : '这只狗狗，还没闻到你的关键词。';
  $('#empty-description').textContent = emptyFavorites ? '点头像右上角的爱心，就能在这里再见。收藏仅保存在当前浏览器。' : '换个关键词，或清除筛选再逛逛。试试「金毛」「二哈」「法斗」。';
  document.querySelectorAll('[data-breed]').forEach(button => {
    const active = button.dataset.breed === breedSelect.value;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('#favorites-filter').setAttribute('aria-pressed', String(onlyFavorites));
  updateFavoriteButtons();
  updatePublicNumbers();
}

function updatePreview() {
  const photo = previewPhotos[previewIndex];
  const breed = breedMap.get(photo.breedId);
  $('#preview-breed').textContent = `${photo.breedId} / ${breed.name}`;
  $('#preview-title').textContent = photo.title;
  $('#image-error').hidden = true;
  $('#preview-image').alt = photoLabel(photo);
  $('#preview-image').src = `assets/jpg/${photo.id}.jpg`;
  $('.preview-resolution').textContent = `${photo.width || 1254} × ${photo.height || 1254} px · JPG${photo.source === 'community' ? ` · 投稿${photo.credit ? ' / ' + photo.credit : ''}` : ' · AI 生成'}`;
  $('#preview-origin').hidden = photo.source !== 'community';
  $('#contribution-source').href = photo.issue?.startsWith('https://github.com/telagod/boop-atlas/issues/') ? photo.issue : 'https://github.com/telagod/boop-atlas/issues';
  $('#preview-position').textContent = `${previewIndex + 1} / ${previewPhotos.length}`;
  $('#download-photo').href = `assets/jpg/${photo.id}.jpg`;
  $('#download-photo').download = `${photo.id}-${photoLabel(photo)}.jpg`;
  $('#previous-photo').disabled = previewPhotos.length < 2;
  $('#next-photo').disabled = previewPhotos.length < 2;
  updateFavoriteButtons();
  updatePublicNumbers();
  $('#preview-blessing-text').textContent = '正在取来这张头像的专属祝福…';
  $('#copy-photo-blessing').disabled = true;
  blessingsView.quoteFor(photo.id).then(quote => {
    if (previewPhotos[previewIndex].id !== photo.id) return;
    $('#preview-blessing-text').textContent = quote ? quote.text : '这张投稿未附专属句，也可以从旺财签筒挑一句祝福。';
    $('#copy-photo-blessing').disabled = !quote;
  }).catch(() => {
    if (previewPhotos[previewIndex].id === photo.id) $('#preview-blessing-text').textContent = '专属祝福暂未取到，请稍后再打开预览；原图下载照常可用。';
  });
}

function openPreview(id, list = visiblePhotos) {
  previewPhotos = [...list];
  previewIndex = previewPhotos.findIndex(photo => photo.id === id);
  returnFocus = document.activeElement;
  scrollPosition = window.scrollY;
  updatePreview();
  document.body.classList.add('modal-open');
  dialog.append($('#toast'));
  dialog.showModal();
  updateFavoriteButtons();
  updatePublicNumbers();
  $('#close-preview').focus({ preventScroll: true });
}

function stepPreview(direction) {
  previewIndex = (previewIndex + direction + previewPhotos.length) % previewPhotos.length;
  updatePreview();
}

grid.addEventListener('click', event => {
  const save = event.target.closest('.card-save');
  const open = event.target.closest('.photo-open');
  if (save) toggleFavorite(save.dataset.id);
  else if (open) openPreview(open.dataset.id);
});
search.addEventListener('input', renderGallery);
breedSelect.addEventListener('change', renderGallery);
document.querySelectorAll('[data-breed]').forEach(button => button.addEventListener('click', () => {
  breedSelect.value = button.dataset.breed;
  renderGallery();
}));
document.querySelectorAll('[data-shape]').forEach(button => button.addEventListener('click', () => setShape(button.dataset.shape)));
$('#favorites-filter').addEventListener('click', () => {
  onlyFavorites = !onlyFavorites;
  renderGallery();
});
$('#reset-filters').addEventListener('click', () => {
  search.value = '';
  breedSelect.value = '';
  onlyFavorites = false;
  renderGallery();
  search.focus({ preventScroll: true });
});
$('#random-photo').addEventListener('click', () => {
  openPreview(visiblePhotos[Math.floor(Math.random() * visiblePhotos.length)].id);
});
$('#save-photo').addEventListener('click', () => toggleFavorite(previewPhotos[previewIndex].id));
$('#close-preview').addEventListener('click', () => dialog.close());
$('#previous-photo').addEventListener('click', () => stepPreview(-1));
$('#next-photo').addEventListener('click', () => stepPreview(1));
dialog.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href]')]
    .filter(control => control.getClientRects().length);
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
dialog.addEventListener('click', event => {
  if (event.target === dialog) {
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  }
});
dialog.addEventListener('close', () => {
  cancelEffects();
  document.body.classList.remove('modal-open');
  document.body.append($('#toast'));
  window.scrollTo({ top: scrollPosition, behavior: 'instant' });
  const replacement = returnFocus?.dataset.rankingKey && document.querySelector(`[data-ranking-key="${returnFocus.dataset.rankingKey}"]`);
  (returnFocus?.isConnected ? returnFocus : replacement || (rankingActive ? $('#leaderboard-view button') : $('#favorites-filter'))).focus({ preventScroll: true });
  if (rankingActive) refreshStats();
});
$('#preview-image').addEventListener('error', () => { $('#image-error').hidden = false; });
$('#retry-image').addEventListener('click', () => {
  $('#image-error').hidden = true;
  const image = $('#preview-image');
  image.src = `assets/jpg/${previewPhotos[previewIndex].id}.jpg`;
});
document.addEventListener('keydown', event => {
  if (event.target.closest('#ceremony, #blessing-library')) return;
  const typing = /INPUT|SELECT|TEXTAREA/.test(event.target.tagName);
  if (dialog.open && !typing) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepPreview(event.key === 'ArrowLeft' ? -1 : 1);
    }
  } else if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (rankingActive) navigateRanking(false);
    search.focus();
  }
});

const heroPhotos = ['01-01', '03-02', '14-02', '31-04'];
$('#hero-shuffle').addEventListener('click', () => {
  heroIndex = (heroIndex + 1) % heroPhotos.length;
  const photo = photoMap.get(heroPhotos[heroIndex]);
  const breed = breedMap.get(photo.breedId);
  $('#hero-image').src = `assets/thumbs/${photo.id}.webp`;
  $('#hero-image').alt = photoLabel(photo);
  $('#hero-label').textContent = `${breed.name} · 今日旺友`;
  $('#hero-open').setAttribute('aria-label', `预览${photoLabel(photo)}`);
});
$('#hero-open').addEventListener('click', () => openPreview(heroPhotos[heroIndex], collection));
renderGallery();

function renderPoem(animate = false, target) {
  const poem = poems[poemIndex];
  document.querySelectorAll('[data-poem-title]').forEach(element => { element.textContent = poem.title; });
  document.querySelectorAll('[data-poem-lines]').forEach(element => {
    element.replaceChildren();
    const lines = element.closest('.poem-sign') ? poem.lines.flatMap(line => line.match(/[^，。]+[，。]/g)) : poem.lines;
    lines.forEach((line, index) => {
      if (index) element.append(document.createElement('br'));
      element.append(document.createTextNode(line));
    });
  });
  if (animate && effectsEnabled && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const sign = target || (dialog.open ? $('#preview-sign') : $('#hero-sign'));
    sign.classList.remove('sign-unfurl');
    void sign.offsetWidth;
    sign.classList.add('sign-unfurl');
  }
}
document.querySelectorAll('[data-next-poem]').forEach(button => button.addEventListener('click', () => {
  poemIndex = (poemIndex + 1) % poems.length;
  renderPoem(true);
}));
document.querySelectorAll('[data-copy-poem]').forEach(button => button.addEventListener('click', async () => {
  const poem = poems[poemIndex];
  try {
    await navigator.clipboard.writeText(`《${poem.title}》\n${poem.lines.join('\n')}\n一声汪，一份旺。—— 鼻尖碰碰 · Boop Atlas`);
    toast('祝福已复制，送给自己，也送给牵挂的人。');
  } catch {
    toast('浏览器未允许复制，请直接选取诗签文字。');
  }
}));
function boopLuck(origin) {
  $('#hero-sign').open = true;
  poemIndex = (poemIndex + 1) % poems.length;
  renderPoem(true);
  $('#luck-result').textContent = `接到《${poems[poemIndex].title}》好签：一声汪，一份旺。愿你抬头有喜，日日有小福。`;
  playLucky('boop', { origin, target: $('#hero-ingot') });
}
$('#boop-luck').addEventListener('click', event => boopLuck(event.currentTarget));
$('#wangcai-boop').addEventListener('click', event => boopLuck(event.currentTarget));
try { effectsEnabled = localStorage.getItem('boop-atlas-effects') !== 'off'; } catch { /* Effects remain usable without storage. */ }
function updateEffects() {
  setEffectsEnabled(effectsEnabled);
  document.body.classList.toggle('effects-off', !effectsEnabled);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#effects-toggle').setAttribute('aria-pressed', String(effectsEnabled));
  $('#effects-toggle').textContent = !effectsEnabled ? '特效 关' : reduced ? '特效 静态' : '特效 开';
  document.dispatchEvent(new CustomEvent('boop-effects-change', { detail: { enabled: effectsEnabled } }));
}
$('#effects-toggle').addEventListener('click', () => {
  effectsEnabled = !effectsEnabled;
  updateEffects();
  try { localStorage.setItem('boop-atlas-effects', effectsEnabled ? 'on' : 'off'); } catch { toast('特效设置仅对本次访问有效。'); }
});
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', updateEffects);
updateEffects();
renderPoem();

async function api(path, body) {
  const response = await fetch(API_BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(voterId ? { 'X-Boop-Voter': voterId } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    keepalive: Boolean(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(response.status === 429 ? '操作有些频繁，请稍后再试。' : '公共服务暂时未能连接。');
  return response.json();
}
function statsStatus(message, failed = false) {
  $('#stats-status').textContent = message;
  $('#stats-status').classList.toggle('is-error', failed);
}
function updatePublicNumbers() {
  if (publicStats) {
    const totals = publicStats.totals;
    $('#stat-visits').textContent = totals.visits.toLocaleString();
    $('#stat-votes').textContent = totals.votes.toLocaleString();
    $('#stat-downloads').textContent = totals.downloads.toLocaleString();
    $('#bundle-jpg').textContent = totals.jpg.toLocaleString();
    $('#bundle-png').textContent = totals.png.toLocaleString();
    $('#stats-since').textContent = `自 ${new Date(publicStats.startedAt).toLocaleDateString('zh-CN')} 起真实累计`;
    grid.querySelectorAll('[data-votes]').forEach(element => { element.textContent = publicStats.photos[element.dataset.votes].votes; });
    grid.querySelectorAll('[data-downloads]').forEach(element => { element.textContent = publicStats.photos[element.dataset.downloads].downloads; });
  }
  grid.querySelectorAll('[data-vote-id]').forEach(button => {
    const id = button.dataset.voteId;
    button.disabled = !publicStats || !voterId || pendingVotes.has(id);
    const voted = myVotes.has(id);
    button.setAttribute('aria-pressed', String(voted));
    button.setAttribute('aria-label', `${voted ? '撤回' : '投'}${photoLabel(photoMap.get(id))}的旺票`);
    button.querySelector('[data-vote-label]').textContent = voted ? '已投 · 撤回' : '投旺票';
  });
  if (dialog.open) {
    const id = previewPhotos[previewIndex].id;
    const voted = myVotes.has(id);
    $('#preview-vote').disabled = !publicStats || !voterId || pendingVotes.has(id);
    $('#preview-vote').setAttribute('aria-pressed', String(voted));
    $('#preview-vote').textContent = `${voted ? '已投旺票 · 点击撤回' : '投一张公开旺票'} · ${publicStats ? publicStats.photos[id].votes : '—'} 票 / ${publicStats ? publicStats.photos[id].downloads : '—'} 次下载`;
  }
  rankingView?.update(publicStats, myVotes, pendingVotes, publicError);
  ceremonyView?.update(publicStats, publicError);
}
async function refreshStats() {
  $('#refresh-stats').disabled = true;
  try {
    publicStats = await api('/stats');
    publicError = null;
    myVotes = new Set(publicStats.myVotes);
    updatePublicNumbers();
    statsStatus(`已同步全站真实统计 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}。匿名浏览器每张限一票，可撤回。`);
    if ($('#sort-order').value !== 'default') renderGallery();
  } catch (error) {
    publicError = '公共数据暂未同步，请稍后刷新。';
    rankingView?.update(publicStats, myVotes, pendingVotes, publicError);
    ceremonyView?.update(publicStats, publicError);
    statsStatus(`${error.message || '公共统计暂时不可用。'}${publicStats ? ' 当前保留上次同步的数据。' : ' 数字暂未读取。'}图库与下载照常可用，点 ↻ 重试。`, true);
  } finally { $('#refresh-stats').disabled = false; }
}
async function voteFor(id, origin) {
  if (pendingVotes.has(id) || !publicStats || !voterId) return;
  const restoreFocus = document.activeElement === origin;
  pendingVotes.add(id);
  updatePublicNumbers();
  const desired = !myVotes.has(id);
  try {
    const result = await api('/vote', { photoId: id, voterId, voted: desired });
    if (result.voted) myVotes.add(id); else myVotes.delete(id);
    publicStats.totals.votes += result.votes - publicStats.photos[id].votes;
    publicStats.photos[id].votes = result.votes;
    updatePublicNumbers();
    toast(result.voted ? '旺票已送达！愿好事汪汪来。' : '旺票已撤回，收藏不会受影响。');
    if (result.voted) playLucky('vote', { origin, target: origin, host: dialog.open ? dialog : document.body });
    await refreshStats();
  } catch (error) {
    toast(`投票状态未确认。${error.message}请刷新票数后重试。`);
    statsStatus('投票状态未确认，请刷新公共统计；不会显示假成功。', true);
  } finally {
    pendingVotes.delete(id);
    updatePublicNumbers();
    if (restoreFocus) {
      const button = dialog.open && previewPhotos[previewIndex].id === id ? $('#preview-vote') : origin.dataset.rankingKey ? document.querySelector(`[data-ranking-key="${origin.dataset.rankingKey}"]`) : document.querySelector(`[data-vote-id="${id}"]`);
      button?.focus({ preventScroll: true });
    }
  }
}
grid.addEventListener('click', event => {
  const button = event.target.closest('[data-vote-id]');
  if (button) voteFor(button.dataset.voteId, button);
});
$('#preview-vote').addEventListener('click', event => voteFor(previewPhotos[previewIndex].id, event.currentTarget));
$('#sort-order').addEventListener('change', renderGallery);
$('#refresh-stats').addEventListener('click', refreshStats);
async function reportEvent(event) {
  try {
    const result = await api('/event', event);
    if (publicStats) {
      publicStats.totals = result.totals;
      if (result.photo) publicStats.photos[result.photo.id].downloads = result.photo.downloads;
      updatePublicNumbers();
    }
  } catch (error) {
    statsStatus('本次统计未确认；下载照常进行。可稍后刷新公共统计查看。', true);
    if (rankingActive) toast(event.type === 'download' ? '本次下载统计未确认；图片下载照常进行，稍后可刷新查看。' : '本次访问统计未确认，榜单仍可浏览。');
  }
}
function downloadIntent(event, photoId, bundle) {
  const origin = event.target.closest('a') || event.currentTarget;
  const key = photoId || bundle;
  const now = Date.now();
  const previous = downloadIntents.get(key);
  if (previous && now - previous.clickedAt < 1200) { event.preventDefault(); return; }
  const intent = previous && now - previous.createdAt < 30000 ? previous : { eventId: crypto.randomUUID(), createdAt: now };
  intent.clickedAt = now;
  downloadIntents.set(key, intent);
  reportEvent({ eventId: intent.eventId, type: 'download', ...(photoId ? { photoId } : { bundle }) });
  if (photoId && dialog.open) {
    $('#save-guidance').textContent = '已发起头像下载。保存图片后，前往微信等应用的头像设置里更换；若浏览器直接打开图片，请长按或右键保存。';
    $('#preview-sign').open = true;
    renderPoem(true);
    const anchor = $('#preview-ingot');
    playLucky('download', { origin, target: anchor, host: dialog });
  } else if (photoId) {
    playLucky('vote', { origin, target: origin });
    toast('头像下载已发起。保存图片后，前往应用头像设置更换，愿好事汪汪来。');
  } else {
    $('#bundle-sign').hidden = false;
    $('#bundle-sign').open = true;
    renderPoem(true, $('#bundle-sign'));
    playLucky('download', { origin, target: origin.querySelector('.ingot-anchor') });
    toast('整包下载已发起，好签也为你留在下载区。保存后再去应用中更换头像。');
  }
}
$('#download-photo').addEventListener('click', event => downloadIntent(event, previewPhotos[previewIndex].id));
document.querySelectorAll('.download-option').forEach(link => link.addEventListener('click', event => downloadIntent(event, null, link.href.includes('-jpg.zip') ? 'jpg' : 'png')));
try {
  voterId = localStorage.getItem('boop-atlas-voter');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(voterId || '')) {
    voterId = crypto.randomUUID();
    localStorage.setItem('boop-atlas-voter', voterId);
  }
} catch {
  voterId = null;
  toast('浏览器未允许保存匿名标识，公开投票暂不可用；下载与收藏仍可使用。');
}
rankingView = mountLeaderboard({ photos: collection, breeds, onPreview: id => openPreview(id, collection), onVote: voteFor, onDownload: (id, event) => downloadIntent(event, id), onRefresh: refreshStats });
const cheer = document.createElement('button');
cheer.type = 'button';
cheer.className = 'ranking-cheer-entry';
cheer.dataset.blessingsOpen = '上榜打气';
cheer.textContent = '给旺友抽句打气话 ↗';
$('#ranking-ceremony').after(cheer);
ceremonyView = mountCeremony({ onRefresh: refreshStats, onGoRanking: () => navigateRanking(true), onPreview: id => openPreview(id, collection) });
blessingsView = mountBlessings({ onToast: toast });
$('#copy-photo-blessing').addEventListener('click', () => blessingsView.copyQuote(previewPhotos[previewIndex].id));
function navigateRanking(active, push = true) {
  rankingActive = active;
  document.documentElement.classList.toggle('is-ranking', active);
  $('#home-content').hidden = active;
  rankingView.setActive(active);
  $('.skip-link').href = active ? '#leaderboard-view' : '#gallery';
  $('.skip-link').textContent = active ? '跳到旺财榜' : '跳到头像图库';
  $('.nav-ranking').setAttribute('aria-current', active ? 'page' : 'false');
  document.title = active ? '旺财榜 · 哪只小狗最旺财？｜鼻尖碰碰 Boop Atlas' : '鼻尖碰碰 · Boop Atlas｜换上小狗头像，财运旺旺来';
  if (push) history.pushState({}, '', active ? '?view=ranking' : './#gallery');
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (push) refreshStats();
}
document.addEventListener('click', event => {
  const link = event.target.closest('a[data-ranking-link]');
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0) {
    event.preventDefault();
    navigateRanking(true);
  }
  if (event.target.closest('[data-ceremony-open], #ranking-ceremony')) ceremonyView.open(publicStats);
  const blessing = event.target.closest('[data-blessings-open]');
  if (blessing) {
    const open = () => blessingsView.open(blessing.dataset.blessingsOpen || undefined);
    if (dialog.open) { dialog.addEventListener('close', open, { once: true }); dialog.close(); }
    else open();
  }
});
window.addEventListener('popstate', () => {
  navigateRanking(new URLSearchParams(location.search).get('view') === 'ranking', false);
  if (rankingActive) refreshStats();
});
navigateRanking(rankingActive, false);
const initialStats = refreshStats();
let opened = false;
function reportOpen() {
  if (!opened && document.visibilityState === 'visible') {
    opened = true;
    initialStats.then(() => reportEvent({ eventId: crypto.randomUUID(), type: 'visit' }));
  }
}
document.addEventListener('visibilitychange', reportOpen);
reportOpen();
const linkedPhoto = new URLSearchParams(location.search).get('dog');
if (collection.some(photo => photo.id === linkedPhoto)) openPreview(linkedPhoto, collection);
if (new URLSearchParams(location.search).get('ceremony') === '1') ceremonyView.open(publicStats);
if (new URLSearchParams(location.search).get('blessings') === '1') blessingsView.open();

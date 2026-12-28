import { breeds, photos } from './catalog.js';

const media = name => new URL(`./assets/ceremony/${name}`, import.meta.url).href;
const thumbnail = id => new URL(`./assets/thumbs/${id}.webp`, import.meta.url).href;
const breedNames = new Map(breeds.map(breed => [breed.id, breed.name]));
const candidates = photos.filter(photo => !photo.withdrawn);
const awardCue = 5.5;

export function mountCeremony({ onRefresh, onGoRanking, onPreview }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'ceremony';
  dialog.className = 'fortune-ceremony';
  dialog.setAttribute('aria-labelledby', 'ceremony-title');
  dialog.setAttribute('aria-describedby', 'ceremony-description');
  dialog.innerHTML = `
    <div class="ceremony-shell">
      <header class="ceremony-header">
        <div><p class="ceremony-eyebrow">BOOP ATLAS · 金铃启幕</p><h2 id="ceremony-title">旺财大典</h2><p id="ceremony-description">一场好彩头，一张真实的旺友奖单。</p></div>
        <button class="ceremony-close" type="button" aria-label="退出旺财大典">退出大典 <span aria-hidden="true">×</span></button>
      </header>
      <div class="ceremony-screen">
        <img class="ceremony-poster" width="1280" height="720" alt="金色玉台与朱红三维旺财舞台">
        <video class="ceremony-film" width="1280" height="720" preload="none" muted playsinline hidden aria-label="旺财大典三维短片，无声音"></video>
        <div class="ceremony-screen-edge" aria-hidden="true"></div>
        <p class="ceremony-film-badge">三维光影 · 无声好彩头</p>
        <div class="ceremony-awards" hidden aria-label="当前公开票数冠军">
          <div class="ceremony-portraits"><div class="ceremony-portrait-track"></div></div>
          <div class="ceremony-award-copy"><p class="ceremony-award-kicker"></p><h3 class="ceremony-award-name"></h3><p class="ceremony-award-votes"></p></div>
        </div>
        <button class="ceremony-skip" type="button">跳到颁奖 <span aria-hidden="true">→</span></button>
      </div>
      <div class="ceremony-transport">
        <div class="ceremony-playback"><button class="ceremony-play" type="button"><span aria-hidden="true">▶</span><span class="ceremony-play-label">播放大典</span></button><button class="ceremony-replay" type="button"><span aria-hidden="true">↻</span> 重播</button><span class="ceremony-time" aria-hidden="true">00:00 / 00:08</span></div>
        <progress class="ceremony-progress" value="0" max="1" aria-label="影片播放进度"></progress>
        <a class="ceremony-ranking" href="?view=ranking">查看最新旺友榜 <span aria-hidden="true">↗</span></a>
      </div>
      <section class="ceremony-register" aria-label="实时奖单说明">
        <div class="ceremony-register-top"><p class="ceremony-state" role="status">正在等待真实奖单。</p><button class="ceremony-refresh" type="button">刷新奖单 <span aria-hidden="true">↻</span></button></div>
        <p class="ceremony-media-status" role="status"></p>
        <div class="ceremony-tie-list" hidden></div>
        <p class="ceremony-disclaimer">奖单按全站真实公开旺票更新；同票共同登榜，零票虚位以待。招财是谐音祝福，不承诺实际收益。</p>
      </section>
    </div>`;
  document.body.append(dialog);

  const find = selector => dialog.querySelector(selector);
  const video = find('.ceremony-film');
  const poster = find('.ceremony-poster');
  const screen = find('.ceremony-screen');
  const awards = find('.ceremony-awards');
  const track = find('.ceremony-portrait-track');
  const tieList = find('.ceremony-tie-list');
  const playLabel = find('.ceremony-play-label');
  const closeButton = find('.ceremony-close');
  const state = find('.ceremony-state');
  const mediaStatus = find('.ceremony-media-status');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let currentStats = null;
  let currentError = '';
  let statsRevision = 0;
  let refreshing = null;
  let opener;
  let originalScroll = 0;
  let bodyWasLocked = false;
  let revealed = false;
  let endingRefreshed = false;
  let playbackRequest = 0;
  let released = true;
  let awardSignature;

  const staticPreferred = () => reducedMotion.matches || document.body.classList.contains('effects-off');
  const nameOf = photo => `${breedNames.get(photo.breedId)} · ${photo.title}`;
  const clock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(Math.floor(value % 60)).padStart(2, '0')}`;

  function syncTransport() {
    const playing = !video.paused && !video.ended;
    playLabel.textContent = playing ? '暂停影片' : video.ended ? '再看一遍' : staticPreferred() ? '手动播放大典' : '播放大典';
    find('.ceremony-play > span:first-child').textContent = playing ? 'Ⅱ' : '▶';
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 8;
    find('.ceremony-progress').value = Math.min(video.currentTime / duration, 1);
    find('.ceremony-time').textContent = `${clock(video.currentTime)} / ${clock(duration)}`;
  }

  function renderAward() {
    const high = currentStats ? Math.max(0, ...candidates.map(photo => currentStats.photos[photo.id].votes)) : null;
    const winners = high > 0 ? candidates.filter(photo => currentStats.photos[photo.id].votes === high) : [];
    const signature = `${high}:${winners.map(photo => photo.id).join(',')}`;
    if (signature === awardSignature) return;
    awardSignature = signature;
    const focused = document.activeElement.closest('.ceremony-portrait,.ceremony-tie-item');
    const focusedId = focused?.dataset.photoId;
    const focusedClass = focused?.className;
    const restoreAwardFocus = () => {
      if (focusedId) (dialog.querySelector(`.${focusedClass}[data-photo-id="${focusedId}"]`) || closeButton).focus({ preventScroll: true });
    };
    track.replaceChildren();
    tieList.replaceChildren();
    tieList.hidden = true;
    const kicker = find('.ceremony-award-kicker');
    const title = find('.ceremony-award-name');
    const count = find('.ceremony-award-votes');
    const setTitle = (full, short = full) => {
      title.replaceChildren();
      for (const [className, text] of [['ceremony-full-name', full], ['ceremony-short-name', short]]) {
        const span = document.createElement('span');
        span.className = className;
        span.textContent = text;
        title.append(span);
      }
    };
    if (!currentStats) {
      screen.classList.remove('has-winners', 'has-ties');
      kicker.textContent = '奖单连接中';
      setTitle('旺友席位，静候揭晓', '静候揭晓');
      count.textContent = '尚未读取票数';
      restoreAwardFocus();
      return;
    }
    screen.classList.toggle('has-winners', winners.length > 0);
    screen.classList.toggle('has-ties', winners.length > 1);
    if (!winners.length) {
      kicker.textContent = '首席旺友';
      setTitle('虚位以待');
      count.textContent = '尚无公开旺票 · 每只都值得被看见';
      restoreAwardFocus();
      return;
    }
    kicker.textContent = winners.length > 1 ? '共同冠军 · 同旺同喜' : '今日首席旺友';
    setTitle(winners.length === 1 ? nameOf(winners[0]) : `${winners.length} 位旺友，共登金台`, winners.length === 1 ? winners[0].title : `${winners.length} 位共同冠军`);
    count.textContent = winners.length > 1 ? `每位 ${high.toLocaleString()} 张真实旺票` : `${high.toLocaleString()} 张真实旺票`;
    for (const photo of winners) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ceremony-portrait';
      button.dataset.photoId = photo.id;
      button.setAttribute('aria-label', `预览共同登榜的${nameOf(photo)}，${high}票`);
      const img = document.createElement('img');
      img.src = thumbnail(photo.id);
      img.width = 400;
      img.height = 400;
      img.loading = 'lazy';
      img.alt = nameOf(photo);
      button.append(img);
      button.addEventListener('click', () => leaveFor(() => onPreview(photo.id)));
      track.append(button);
      if (winners.length > 1) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'ceremony-tie-item';
        item.dataset.photoId = photo.id;
        item.textContent = nameOf(photo);
        item.addEventListener('click', () => leaveFor(() => onPreview(photo.id)));
        tieList.append(item);
      }
    }
    tieList.hidden = winners.length < 2 || !revealed;
    restoreAwardFocus();
  }

  function renderStatus() {
    state.classList.toggle('is-error', Boolean(currentError));
    if (refreshing) state.textContent = currentStats ? '正在同步最新奖单；画面保留上次读取的真实票数。' : '正在读取全站真实票数…';
    else if (currentError) state.textContent = `${currentError}${currentStats ? ' 当前保留上次读取的奖单。' : ' 暂未读取奖单，不以零票替代。'}`;
    else if (currentStats) state.textContent = '奖单来自全站公开旺票 · 点旺友头像可查看原图';
    else state.textContent = '公共奖单尚未读取，图库与影片仍可使用。';
  }

  function update(stats, errorText = '') {
    currentStats = stats;
    currentError = errorText || '';
    statsRevision++;
    renderAward();
    renderStatus();
  }

  async function refreshAward() {
    if (refreshing) return refreshing;
    const revision = statsRevision;
    const restoreFocus = document.activeElement === find('.ceremony-refresh');
    find('.ceremony-refresh').disabled = true;
    refreshing = Promise.resolve().then(onRefresh).then(result => {
      if (result?.photos && result?.totals) update(result);
      else if (statsRevision === revision) currentError = '本次奖单未能确认，请稍后刷新。';
    }).catch(() => {
      currentError = '公共服务暂未连接，请稍后刷新。';
    }).finally(() => {
      refreshing = null;
      find('.ceremony-refresh').disabled = false;
      renderStatus();
      if (dialog.open && restoreFocus && (document.activeElement === document.body || document.activeElement === dialog)) {
        find('.ceremony-refresh').focus({ preventScroll: true });
      }
    });
    renderStatus();
    return refreshing;
  }

  function revealAward() {
    revealed = true;
    awards.hidden = false;
    screen.classList.add('is-awarded');
    find('.ceremony-skip').hidden = true;
    tieList.hidden = !screen.classList.contains('has-ties');
    if (!endingRefreshed) {
      endingRefreshed = true;
      refreshAward();
    }
  }

  function showStatic(message = '') {
    playbackRequest++;
    video.pause();
    video.hidden = true;
    poster.hidden = false;
    mediaStatus.textContent = message;
    revealAward();
    syncTransport();
  }

  async function play(restart = false) {
    if (!dialog.open) return;
    const picture = screen.getBoundingClientRect();
    const viewport = dialog.getBoundingClientRect();
    if (Math.min(picture.bottom, viewport.bottom, innerHeight) <= Math.max(picture.top, viewport.top, 0)) {
      showStatic('画面暂时离屏，已保持暂停。回到画面后可手动播放。');
      return;
    }
    const request = ++playbackRequest;
    if (!video.hasAttribute('src')) {
      video.src = media('ceremony.mp4');
      video.load();
    }
    if (restart || video.ended) {
      video.currentTime = 0;
      endingRefreshed = false;
    }
    if (video.currentTime < awardCue) {
      revealed = false;
      awards.hidden = true;
      tieList.hidden = true;
      screen.classList.remove('is-awarded');
      find('.ceremony-skip').hidden = false;
    }
    video.hidden = false;
    poster.hidden = true;
    video.muted = true;
    mediaStatus.textContent = '正在载入三维短片，奖单稍后揭晓。';
    try {
      await video.play();
      if (!dialog.open || request !== playbackRequest) return;
      mediaStatus.textContent = '金币光影是好彩头，奖单数字始终来自真实旺票。';
    } catch {
      if (!dialog.open || request !== playbackRequest) return;
      showStatic('影片暂未播放。可点「播放大典」重试，实时奖单照常可看。');
    }
    syncTransport();
  }

  function open(stats = currentStats) {
    if (dialog.open) return;
    update(stats, currentError);
    opener = document.activeElement;
    originalScroll = window.scrollY;
    bodyWasLocked = document.body.classList.contains('modal-open');
    released = false;
    document.body.classList.add('modal-open');
    poster.src = media('poster.webp');
    video.poster = media('poster.webp');
    dialog.showModal();
    dialog.scrollTop = 0;
    find('.ceremony-shell').scrollTop = 0;
    closeButton.focus({ preventScroll: true });
    endingRefreshed = false;
    refreshAward();
    if (staticPreferred()) showStatic('已尊重你的动态效果设置。当前展示静态奖单，也可明确选择手动播放。');
    else play(true);
  }

  function releasePlayback() {
    if (released) return;
    released = true;
    playbackRequest++;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.hidden = true;
    poster.hidden = false;
    if (!bodyWasLocked) document.body.classList.remove('modal-open');
    window.scrollTo({ top: originalScroll, behavior: 'instant' });
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    syncTransport();
  }

  function close() {
    if (dialog.open) {
      dialog.close();
      releasePlayback();
    }
  }

  function leaveFor(action) {
    if (!dialog.open) { action(); return; }
    dialog.addEventListener('close', () => { if (!dialog.open) action(); }, { once: true });
    close();
  }

  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', () => { if (!dialog.open) releasePlayback(); });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = [...dialog.querySelectorAll('button:not(:disabled),a[href]')].filter(element => element.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  find('.ceremony-play').addEventListener('click', () => {
    if (video.paused || video.hidden) play();
    else { video.pause(); syncTransport(); mediaStatus.textContent = '影片已暂停。可继续播放，或直接跳到颁奖。'; }
  });
  find('.ceremony-replay').addEventListener('click', () => play(true));
  find('.ceremony-skip').addEventListener('click', () => showStatic('礼成。以下为刚刚读取的真实旺友奖单。'));
  find('.ceremony-refresh').addEventListener('click', refreshAward);
  find('.ceremony-ranking').addEventListener('click', event => { event.preventDefault(); leaveFor(onGoRanking); });
  video.addEventListener('play', syncTransport);
  video.addEventListener('pause', syncTransport);
  video.addEventListener('loadedmetadata', syncTransport);
  video.addEventListener('timeupdate', () => {
    syncTransport();
    if (video.currentTime >= awardCue) revealAward();
  });
  video.addEventListener('ended', () => { revealAward(); syncTransport(); mediaStatus.textContent = '礼成。愿你一声汪、一份旺；奖单仍按真实票数更新。'; });
  video.addEventListener('error', () => {
    if (dialog.open && video.hasAttribute('src')) showStatic('三维短片暂未载入。静态奖单仍可使用，可稍后重试播放。');
  });
  poster.addEventListener('error', () => {
    poster.hidden = true;
    if (dialog.open) mediaStatus.textContent = '舞台海报暂未载入，真实奖单仍可查看。';
  });
  reducedMotion.addEventListener('change', event => {
    if (dialog.open && event.matches) showStatic('已切换为减少动态效果，静态奖单保持可读。');
  });
  document.addEventListener('boop-effects-change', event => {
    if (dialog.open && !event.detail.enabled) showStatic('特效已关闭，影片已暂停。静态奖单保持可读。');
  });
  document.addEventListener('visibilitychange', () => {
    if (dialog.open && document.visibilityState !== 'visible') { video.pause(); syncTransport(); }
  });
  new IntersectionObserver(entries => {
    if (dialog.open && !entries[0].isIntersecting && !video.paused) {
      video.pause();
      syncTransport();
      mediaStatus.textContent = '影片离屏，已暂停。回到画面后可手动继续播放。';
    }
  }, { threshold: 0.05 }).observe(screen);
  return { open, update, close };
}

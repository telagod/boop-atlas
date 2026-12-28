const defaultScenes = ['旺财好签', '日常小喜', '换个头像'];

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function mountBlessings({ onToast }) {
  const dialog = node('dialog', 'blessing-library');
  dialog.id = 'blessing-library';
  dialog.setAttribute('aria-labelledby', 'blessing-library-title');
  const close = node('button', 'blessing-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', '关闭祝福签筒');
  const shell = node('div', 'blessing-shell');
  const header = node('header', 'blessing-header');
  header.append(node('p', 'blessing-kicker', 'BOOP ATLAS · A LITTLE BLESSING TO KEEP'));
  const heading = node('h2', '', '旺旺签筒');
  heading.id = 'blessing-library-title';
  header.append(heading, node('p', 'blessing-intro', '520 句心意，挑一份合时宜。'));

  const toolbar = node('div', 'blessing-toolbar');
  const sceneLabel = node('label', 'blessing-scene-label', '想为哪件小事添个旺');
  sceneLabel.htmlFor = 'blessing-scene';
  const select = node('select', 'blessing-scene');
  select.id = 'blessing-scene';
  const defaultOption = node('option', '', '日常好签 · 轻松抽一份');
  defaultOption.value = 'default';
  select.append(defaultOption);
  toolbar.append(sceneLabel, select);

  const card = node('article', 'blessing-card');
  card.hidden = true;
  const cardTop = node('div', 'blessing-card-top');
  const number = node('span', 'blessing-number');
  const seal = node('span', 'blessing-seal', '旺');
  seal.setAttribute('aria-hidden', 'true');
  cardTop.append(number, seal);
  const dog = node('div', 'blessing-dog');
  dog.hidden = true;
  const dogImage = node('img');
  dogImage.width = 400;
  dogImage.height = 400;
  const dogCaption = node('span');
  dog.append(dogImage, dogCaption);
  const quoteTitle = node('h3', 'blessing-quote-title');
  const body = node('div', 'blessing-lines');
  body.id = 'blessing-body';
  body.setAttribute('aria-label', '祝福正文');
  card.append(cardTop, dog, quoteTitle, body);

  const errorPanel = node('div', 'blessing-error');
  errorPanel.hidden = true;
  errorPanel.append(node('strong', '', '签筒暂时未能打开'), node('p', '', '祝福还在，只是网络暂时没送到。请重试，或直接下载完整 TXT。'));
  const errorDetail = node('p', 'blessing-error-detail');
  const retry = node('button', 'blessing-retry', '重新读取祝福库');
  retry.type = 'button';
  errorPanel.append(errorDetail, retry);

  const status = node('p', 'blessing-status', '只在需要时读取祝福库。');
  status.id = 'blessing-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const actions = node('div', 'blessing-actions');
  const drawButton = node('button', 'blessing-draw', '再抽一签 ↻');
  drawButton.id = 'blessing-draw';
  const copyButton = node('button', 'blessing-copy', '复制这句祝福');
  copyButton.id = 'blessing-copy';
  const selectButton = node('button', 'blessing-select-text', '选中正文');
  selectButton.id = 'blessing-select-text';
  for (const button of [drawButton, copyButton, selectButton]) button.type = 'button';
  actions.append(drawButton, copyButton, selectButton);
  const footer = node('footer', 'blessing-footer');
  const download = node('a', 'blessing-download', '下载 520 条祝福 TXT ↓');
  download.href = 'assets/blessings/boop-blessings.txt';
  download.download = '鼻尖碰碰-520条旺财祝福.txt';
  footer.append(download, node('p', '', '默认只抽日常通用好签；生日、考试、告白等场景，请主动选择。'));
  shell.append(header, toolbar, card, errorPanel, status, actions, footer);
  dialog.append(close, shell);
  document.body.append(dialog);

  let catalogPromise;
  let current = null;
  let currentScene = 'default';
  let optionsReady = false;
  let returnFocus;
  let scrollPosition = 0;
  let bodyWasLocked = false;
  const bags = new Map();

  function loadCatalog() {
    if (!catalogPromise) {
      catalogPromise = fetch(new URL('./assets/blessings/catalog.json', import.meta.url)).then(async response => {
        if (!response.ok) throw new Error(`祝福库读取失败（HTTP ${response.status}）。`);
        const catalog = await response.json();
        if (!Array.isArray(catalog.quotes) || catalog.quotes.length !== 520) throw new Error('祝福库内容不完整，请稍后重试。');
        return {
          ...catalog,
          byPhoto: new Map(catalog.quotes.filter(quote => quote.photoId).map(quote => [quote.photoId, quote])),
          byId: new Map(catalog.quotes.map(quote => [quote.id, quote])),
        };
      });
    }
    return catalogPromise;
  }

  function setBusy(busy) {
    shell.setAttribute('aria-busy', String(busy));
    select.disabled = busy;
    drawButton.disabled = busy;
    copyButton.disabled = busy || !current;
    selectButton.disabled = busy || !current;
    if (busy) status.textContent = '正在轻轻打开祝福签筒…';
  }

  function populateOptions(catalog) {
    if (optionsReady) return;
    for (const scene of catalog.scenes.filter(scene => scene !== '小狗专属')) {
      const option = node('option', '', scene);
      option.value = scene;
      select.append(option);
    }
    const dogsOption = node('option', '', '小狗专属 · 180 张头像各有一句');
    dogsOption.value = '小狗专属';
    select.append(dogsOption);
    optionsReady = true;
  }

  function renderQuote(quote, poolSize, remaining) {
    current = quote;
    card.hidden = false;
    errorPanel.hidden = true;
    number.textContent = `第 ${quote.id} 签 · ${quote.scene}`;
    const isPoem = quote.scene === '七言诗签';
    quoteTitle.textContent = isPoem ? `《${quote.title}》` : quote.photoId ? '这只小狗，想对你说' : quote.scene;
    body.classList.toggle('is-poem', isPoem);
    body.replaceChildren(...quote.lines.map(line => node('p', '', line)));
    dog.hidden = !quote.photoId;
    if (quote.photoId) {
      dogImage.src = `assets/thumbs/${quote.photoId}.webp`;
      dogImage.alt = `${quote.breed} · ${quote.title}`;
      dogCaption.textContent = `${quote.breed} · ${quote.title}`;
    }
    status.textContent = `本轮已抽 ${poolSize - remaining} / ${poolSize} 签 · 这一轮不重复，慢慢挑。`;
    setBusy(false);
    card.classList.remove('blessing-unfurl');
    void card.offsetWidth;
    card.classList.add('blessing-unfurl');
  }

  function renderError(error) {
    current = null;
    card.hidden = true;
    errorPanel.hidden = false;
    errorDetail.textContent = error.message || '请检查网络连接后重试。';
    setBusy(false);
    drawButton.disabled = true;
    select.disabled = true;
    status.textContent = '祝福未能读取，没有用临时文案代替。TXT 下载仍可直接使用。';
  }

  async function draw(scene = currentScene) {
    const catalog = await loadCatalog();
    populateOptions(catalog);
    const pool = catalog.quotes.filter(quote => scene === 'default' ? defaultScenes.includes(quote.scene) : quote.scene === scene);
    if (!pool.length) throw new Error('没有找到这个祝福场景，请重新选择。');
    let bag = bags.get(scene);
    if (!bag || !bag.remaining.length) {
      const remaining = [...pool];
      for (let index = remaining.length - 1; index > 0; index--) {
        const swap = Math.floor(Math.random() * (index + 1));
        [remaining[index], remaining[swap]] = [remaining[swap], remaining[index]];
      }
      if (remaining.length > 1 && remaining[remaining.length - 1].id === bag?.lastId) {
        [remaining[0], remaining[remaining.length - 1]] = [remaining[remaining.length - 1], remaining[0]];
      }
      bag = { remaining, lastId: bag?.lastId };
      bags.set(scene, bag);
    }
    const quote = bag.remaining.pop();
    bag.lastId = quote.id;
    currentScene = scene;
    select.value = scene;
    renderQuote(quote, pool.length, bag.remaining.length);
    return quote;
  }

  async function requestDraw(scene = currentScene) {
    setBusy(true);
    try {
      return await draw(scene);
    } catch (error) {
      renderError(error);
      return null;
    }
  }

  async function quoteFor(photoId) {
    return (await loadCatalog()).byPhoto.get(photoId) || null;
  }

  async function copyBody(quote) {
    try {
      await navigator.clipboard.writeText(quote.text);
      if (dialog.open) status.textContent = '祝福正文已复制，可以把这一份旺送给喜欢的人。';
      onToast('祝福正文已复制，把这一份旺送给喜欢的人。');
      return true;
    } catch {
      if (dialog.open) status.textContent = '复制未完成。可点「选中正文」后复制，或下载完整 TXT。';
      onToast('复制未完成。请点「选中正文」后复制，或下载完整 TXT。');
      return false;
    }
  }

  async function copyQuote(id) {
    try {
      const catalog = await loadCatalog();
      const quote = catalog.byPhoto.get(id) || catalog.byId.get(id);
      if (!quote) {
        onToast('这位旺友暂时还没有专属祝福。');
        return false;
      }
      return await copyBody(quote);
    } catch {
      onToast('祝福库未能连接，这次没有复制成功。请打开签筒重试或下载 TXT。');
      return false;
    }
  }

  async function open(scene = 'default') {
    if (!dialog.open) {
      returnFocus = document.activeElement;
      scrollPosition = window.scrollY;
      bodyWasLocked = document.body.classList.contains('modal-open');
      document.body.classList.add('modal-open');
      dialog.showModal();
      close.focus({ preventScroll: true });
    }
    return requestDraw(scene);
  }

  close.addEventListener('click', () => dialog.close());
  drawButton.addEventListener('click', () => requestDraw());
  select.addEventListener('change', () => requestDraw(select.value));
  copyButton.addEventListener('click', () => { if (current) copyBody(current); });
  selectButton.addEventListener('click', () => {
    if (!current) return;
    const range = document.createRange();
    range.selectNodeContents(body);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = '正文已选中，可按 Ctrl+C / ⌘C 复制；手机上也可长按正文。';
    onToast('正文已选中，可以复制；手机上也可长按正文选取。');
  });
  retry.addEventListener('click', () => {
    catalogPromise = null;
    requestDraw();
  });
  dialog.addEventListener('close', () => {
    if (!bodyWasLocked) document.body.classList.remove('modal-open');
    window.scrollTo({ top: scrollPosition, behavior: 'instant' });
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = [...dialog.querySelectorAll('button:not([disabled]), select:not([disabled]), a[href]')]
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

  setBusy(false);
  return { open, quoteFor, copyQuote, draw };
}

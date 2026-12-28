import { breeds, photos } from './catalog.js';

const $ = (selector) => document.querySelector(selector);
const breedMap = new Map(breeds.map(breed => [breed.id, breed]));
const photoMap = new Map(photos.map(photo => [photo.id, photo]));
const collection = [...photos].sort((a, b) => a.id.slice(3).localeCompare(b.id.slice(3)) || a.breedId.localeCompare(b.breedId));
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

function toast(message) {
  const element = $('#toast');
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
  open.innerHTML = `<div class="photo-image"><img src="assets/thumbs/${photo.id}.webp" width="400" height="400" loading="lazy" decoding="async" alt="${photoLabel(photo)}"></div><span class="photo-caption"><strong>${breed.name}</strong><small>${photo.id}</small></span><span class="photo-title">${photo.title}</span>`;
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'card-save';
  save.dataset.id = photo.id;
  card.append(open, save);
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
}

function updatePreview() {
  const photo = previewPhotos[previewIndex];
  const breed = breedMap.get(photo.breedId);
  $('#preview-breed').textContent = `${photo.breedId} / ${breed.name}`;
  $('#preview-title').textContent = photo.title;
  $('#image-error').hidden = true;
  $('#preview-image').alt = photoLabel(photo);
  $('#preview-image').src = `assets/jpg/${photo.id}.jpg`;
  $('#preview-position').textContent = `${previewIndex + 1} / ${previewPhotos.length}`;
  $('#download-photo').href = `assets/jpg/${photo.id}.jpg`;
  $('#download-photo').download = `${photo.id}-${photoLabel(photo)}.jpg`;
  $('#previous-photo').disabled = previewPhotos.length < 2;
  $('#next-photo').disabled = previewPhotos.length < 2;
  updateFavoriteButtons();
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
  document.body.classList.remove('modal-open');
  document.body.append($('#toast'));
  window.scrollTo({ top: scrollPosition, behavior: 'instant' });
  (returnFocus?.isConnected ? returnFocus : $('#favorites-filter')).focus({ preventScroll: true });
});
$('#preview-image').addEventListener('error', () => { $('#image-error').hidden = false; });
$('#retry-image').addEventListener('click', () => {
  $('#image-error').hidden = true;
  const image = $('#preview-image');
  image.src = `assets/jpg/${previewPhotos[previewIndex].id}.jpg`;
});
document.addEventListener('keydown', event => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(event.target.tagName);
  if (dialog.open && !typing) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      stepPreview(event.key === 'ArrowLeft' ? -1 : 1);
    }
  } else if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    search.focus();
  }
});

const heroPhotos = ['01-01', '03-02', '14-02', '31-04'];
$('#hero-shuffle').addEventListener('click', () => {
  heroIndex = (heroIndex + 1) % heroPhotos.length;
  const photo = photoMap.get(heroPhotos[heroIndex]);
  const breed = breedMap.get(photo.breedId);
  $('#hero-image').src = `assets/jpg/${photo.id}.jpg`;
  $('#hero-image').alt = photoLabel(photo);
  $('#hero-label').textContent = `${photo.breedId} / ${breed.name}`;
  $('#hero-open').setAttribute('aria-label', `预览${photoLabel(photo)}`);
});
$('#hero-open').addEventListener('click', () => openPreview(heroPhotos[heroIndex], collection));
renderGallery();

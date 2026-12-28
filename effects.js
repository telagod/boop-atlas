// Finite, interruptible ornament. The result and poem remain in the page UI.
let enabled = true;
let scene;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const coinURL = new URL('./assets/lucky/paw-coin.webp', import.meta.url).href;

export function cancelEffects() {
  if (!scene) return;
  clearTimeout(scene.timer);
  scene.animations.forEach(animation => animation.cancel());
  scene.layer.remove();
  scene = undefined;
}

export function setEffectsEnabled(value) {
  enabled = value;
  if (!enabled) cancelEffects();
}

reducedMotion.addEventListener('change', event => {
  if (event.matches) cancelEffects();
});

const between = (min, max) => min + Math.random() * (max - min);
const center = element => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};
const transform = (x, y, scale = 1, rotate = 0) =>
  `translate3d(${x}px,${y}px,0) rotate(${rotate}deg) scale(${scale})`;

export function playLucky(kind, { origin, target, host } = {}) {
  cancelEffects();
  if (!enabled || reducedMotion.matches) return false;

  const landing = target ? center(target) : origin ? center(origin) : { x: innerWidth / 2, y: innerHeight * 0.6 };
  const source = origin ? center(origin) : landing;
  const isVote = kind === 'vote';
  const isDownload = kind === 'download';
  const count = isVote ? 1 : isDownload ? 12 : 8;
  const layer = document.createElement('div');
  layer.className = 'lucky-fx';
  layer.setAttribute('aria-hidden', 'true');
  (host || origin?.closest('dialog[open]') || target?.closest('dialog[open]') || document.body).append(layer);
  scene = { layer, animations: [], timer: undefined };

  const animate = (element, frames, duration, delay = 0, easing = 'linear') => {
    element.dataset.luckyParticle = '';
    layer.append(element);
    scene.animations.push(element.animate(frames, { duration, delay, easing, fill: 'both' }));
  };

  // A sampled ballistic path gives the coin a constant horizontal velocity
  // and visible acceleration as it falls into the receiving ingot.
  for (let index = 0; index < count; index++) {
    const coin = document.createElement('img');
    coin.src = coinURL;
    coin.alt = '';
    coin.className = 'lucky-fx__coin';
    const size = isVote ? 33 : between(27, innerWidth < 520 ? 43 : 54);
    coin.style.width = `${size}px`;
    coin.style.height = `${size}px`;
    const side = index % 2 ? -1 : 1;
    const start = isVote
      ? { x: source.x - 10, y: source.y + 7 }
      : { x: landing.x + side * between(70, Math.min(innerWidth * 0.37, 255)), y: landing.y - between(30, 155) };
    const end = { x: landing.x + between(-9, 9), y: landing.y + between(-2, 6) };
    const height = isVote ? 97 : between(70, 155);
    const spin = side * between(400, 820);
    const tilt = between(-32, 32);
    const depth = index % 3 === 0 ? 0.7 : 1;
    coin.style.zIndex = depth === 1 ? '2' : '1';
    const frames = Array.from({ length: 33 }, (_, step) => {
      const time = step / 32;
      const x = start.x + (end.x - start.x) * time - size / 2;
      const y = start.y + (end.y - start.y) * time - 4 * height * time * (1 - time) - size / 2;
      const scale = depth * (1 - Math.max(0, time - 0.82) * 3);
      return {
        offset: time,
        transform: `perspective(600px) translate3d(${x}px,${y}px,${Math.sin(time * Math.PI) * 35}px) rotateY(${tilt + spin * time}deg) rotateZ(${side * time * 150}deg) scale(${scale})`,
        opacity: time < 0.04 ? time / 0.04 : time > 0.91 ? (1 - time) / 0.09 : 1,
      };
    });
    animate(coin, frames, isVote ? 880 : between(1050, 1280), isVote ? 0 : index * (isDownload ? 42 : 48));
  }

  const sparkCount = isVote ? 4 : 6;
  for (let index = 0; index < sparkCount; index++) {
    const spark = document.createElement('span');
    spark.className = 'lucky-fx__spark';
    spark.innerHTML = '<svg viewBox="0 0 32 32"><path d="M16 1 19 13 31 16 19 19 16 31 13 19 1 16 13 13Z"/></svg>';
    const angle = (index / sparkCount) * Math.PI * 2 + 0.3;
    const reach = between(35, isVote ? 70 : 105);
    const startX = landing.x - 12;
    const startY = landing.y - 12;
    animate(spark, [
      { transform: transform(startX, startY, 0.15, -20), opacity: 0 },
      { transform: transform(startX + Math.cos(angle) * reach * 0.65, startY + Math.sin(angle) * reach * 0.65, 1, 0), opacity: 0.9, offset: 0.4 },
      { transform: transform(startX + Math.cos(angle) * reach, startY + Math.sin(angle) * reach + 13, 0.25, 30), opacity: 0 },
    ], 540, (isVote ? 430 : isDownload ? 1270 : 1020) + index * 25, 'cubic-bezier(.16,.7,.35,1)');
  }

  const glint = document.createElement('span');
  glint.className = 'lucky-fx__glint';
  animate(glint, [
    { transform: transform(landing.x - 78, landing.y - 78, 0.55, -75), opacity: 0 },
    { transform: transform(landing.x - 78, landing.y - 78, 1.1, 0), opacity: 0.55, offset: 0.45 },
    { transform: transform(landing.x - 78, landing.y - 78, 1.35, 85), opacity: 0 },
  ], 850, isVote ? 180 : 550, 'cubic-bezier(.2,.65,.3,1)');

  if (!isVote) {
    const seal = document.createElement('span');
    seal.className = 'lucky-fx__seal';
    seal.innerHTML = '<b>福</b><small>旺旺来</small>';
    const x = Math.min(innerWidth - 74, Math.max(12, landing.x + 25));
    const y = Math.min(innerHeight - 88, Math.max(12, landing.y - 87));
    animate(seal, [
      { transform: transform(x, y - 24, 1.45, -16), opacity: 0 },
      { transform: transform(x, y + 2, 0.92, -9), opacity: 1, offset: 0.2 },
      { transform: transform(x, y, 1, -9), opacity: 1, offset: 0.34 },
      { transform: transform(x, y, 1, -9), opacity: 1, offset: 0.75 },
      { transform: transform(x, y - 4, 1, -9), opacity: 0 },
    ], 780, isDownload ? 1470 : 1270, 'cubic-bezier(.18,.7,.3,1)');
  }

  scene.timer = setTimeout(cancelEffects, isVote ? 1300 : isDownload ? 2350 : 2200);
  return true;
}

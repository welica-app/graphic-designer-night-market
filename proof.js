'use strict';

const get = id => document.getElementById(id);
const market = window.proofMode === 'market';
const stage = get('stage');
const art = get('art');
const cover = get('cover');
const timer = get('timer');
const select = get('mode');
const picture = get('file');
let objectUrl = '';
let timerHandle = 0;
let imageRequest = 0;
let loading = false;

const modes = market
  ? [['distance','Distance'],['tiny','6 cm'],['grey','Greyscale and blur'],['detail','Detail']]
  : [['phone','360 px phone'],['detail','Full size']];
for (const [id,label] of modes) select.add(new Option(label,id));

get('title').textContent = market ? 'Night Market proof' : 'Repair Café phone proof';
get('market-controls').hidden = !market;
get('ppi-section').hidden = !market;
get('pdf-section').hidden = !market;
get('notes-label').textContent = market ? 'Fact, place on the graphic or reading difficulty' : 'First read, reading order, crop and spacing';

function numeric(id, fallback) {
  const control = get(id);
  if (!Number.isFinite(control.valueAsNumber) || !control.validity.valid) return fallback;
  return control.valueAsNumber;
}

function size() {
  const pxPerMm = 226.77 / numeric('bar-mm',60);
  const distanceWidth = numeric('distance-mm',148.5);
  const widths = {distance:distanceWidth*pxPerMm,tiny:60*pxPerMm,grey:60*pxPerMm,phone:360,detail:art.naturalWidth || 360};
  const width = widths[select.value];
  art.style.width = width + 'px';
  cover.style.width = Math.min(width,stage.clientWidth - 24) + 'px';
  cover.style.height = Math.min(640,width * ((art.naturalHeight || 420)/(art.naturalWidth || 297))) + 'px';
  if (market) {
    const distance = 3 * distanceWidth / 297;
    get('condition').textContent = select.value === 'distance' ? distance.toFixed(2) + ' m from a ' + distanceWidth + ' mm-wide view' :
      select.value === 'detail' ? 'Detail view · outside the timed looks' :
      select.value === 'grey' ? '60 mm wide · greyscale · 2.5 CSS px blur · arm’s length' : '60 mm wide · arm’s length';
  }
  art.classList.toggle('blurred',select.value === 'grey');
}

function ready(reason = 'Ready') {
  clearTimeout(timerHandle);
  const detail = select.value === 'detail' && Boolean(objectUrl) && !loading;
  stage.dataset.phase = detail ? 'detail' : 'ready';
  art.hidden = !detail;
  cover.hidden = detail;
  cover.textContent = reason;
  timer.textContent = '';
  get('start').disabled = !objectUrl || detail || loading;
  get('cancel').disabled = true;
  picture.disabled = false;
  select.disabled = false;
  get('bar-mm').disabled = false;
  get('distance-mm').disabled = false;
  size();
}

function closeLook(reason) {
  ready(reason);
  stage.dataset.phase = 'complete';
  timer.textContent = reason;
}

get('start').onclick = () => {
  if (get('start').disabled) return;
  const width = parseFloat(art.style.width);
  const height = width * art.naturalHeight / art.naturalWidth;
  if (width+24 > stage.clientWidth || height+24 > window.innerHeight) {
    if (market && select.value === 'distance') {
      const cssPerMm = 226.77 / numeric('bar-mm',60);
      const limit = Math.min(stage.clientWidth-24,(window.innerHeight-24)*art.naturalWidth/art.naturalHeight);
      timer.textContent = 'Choose a view width up to ' + Math.floor(limit / cssPerMm) + ' mm or use a larger screen.';
    } else {
      timer.textContent = 'Use a screen where the entire proof fits.';
    }
    return;
  }
  cover.hidden = true;
  art.hidden = false;
  stage.scrollIntoView({block:'start'});
  stage.dataset.phase = 'timed';
  timer.textContent = 'Look now';
  get('start').disabled = true;
  get('cancel').disabled = false;
  picture.disabled = true;
  select.disabled = true;
  get('bar-mm').disabled = true;
  get('distance-mm').disabled = true;
  timerHandle = setTimeout(() => closeLook('Time. Record the observation.'),5000);
};

get('cancel').onclick = () => closeLook('Look ended early. Repeat for a score.');
document.addEventListener('keydown',event => {
  if (event.key === 'Escape' && stage.dataset.phase === 'timed') closeLook('Look ended early. Repeat for a score.');
});
document.addEventListener('visibilitychange',() => {
  if (document.hidden && stage.dataset.phase === 'timed') closeLook('Look interrupted. Repeat for a score.');
});
select.onchange = () => ready();
get('bar-mm').oninput = size;
get('distance-mm').oninput = size;
window.addEventListener('resize',size);

picture.onchange = async event => {
  const request = ++imageRequest;
  const file = event.target.files[0];
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = '';
  art.removeAttribute('src');
  get('dimensions').textContent = '';
  loading = true;
  ready('Loading');
  if (!file) { loading = false; ready(); return; }
  const blobUrl = URL.createObjectURL(file);
  try {
    const signature = new Uint8Array(await file.slice(0,8).arrayBuffer());
    if (String(signature) !== '137,80,78,71,13,10,26,10') throw new Error();
    art.src = blobUrl;
    await art.decode();
    if (request !== imageRequest) { URL.revokeObjectURL(blobUrl); return; }
    objectUrl = blobUrl;
    get('dimensions').textContent = art.naturalWidth + ' × ' + art.naturalHeight + ' px';
  } catch {
    URL.revokeObjectURL(blobUrl);
    if (request === imageRequest) get('dimensions').textContent = 'This file is not a readable PNG.';
  } finally {
    if (request === imageRequest) { loading = false; ready(); }
  }
};

function luminance(colour) {
  if (!/^#?[\da-f]{6}$/i.test(colour)) return NaN;
  const [r,g,b] = colour.replace('#','').match(/../g).map(channel => {
    const value = parseInt(channel,16)/255;
    return value <= .04045 ? value/12.92 : ((value+.055)/1.055)**2.4;
  });
  return r*.2126 + g*.7152 + b*.0722;
}
function contrast() {
  const values = ['foreground','background'].map(id => luminance(get(id).value.trim()));
  const ratio = (Math.max(...values)+.05)/(Math.min(...values)+.05);
  get('contrast').textContent = Number.isFinite(ratio) ? ratio.toFixed(2) + ':1 · ' + (ratio >= 4.5 ? 'meets 4.5:1' : 'below 4.5:1') : 'Enter two six-digit hex colours.';
}
function resolution() {
  const [pxW,pxH,mmW,mmH] = ['width-px','height-px','width-mm','height-mm'].map(id => numeric(id,NaN));
  const axes = [pxW * 25.4/mmW, pxH * 25.4/mmH];
  const fitted = Math.min(...axes);
  get('ppi').textContent = Number.isFinite(fitted) ? axes.map(value => value.toFixed(1)).join(' / ') + ' ppi · cover crop ' + fitted.toFixed(1) + ' ppi' : 'Enter positive dimensions.';
}
for (const id of ['foreground','background']) get(id).oninput = contrast;
for (const id of ['width-px','height-px','width-mm','height-mm']) get(id).oninput = resolution;
get('pdf').onchange = async event => {
  const file = event.target.files[0];
  const output = get('pdf-result');
  output.textContent = '';
  if (!file) return;
  const text = await file.slice(0,1800).text();
  const mm = point => Number(point)*25.4/72;
  function box(name) {
    const found = text.match(new RegExp('/' + name + ' \\[([-0-9. ]+)\\]'));
    if (!found) throw new Error();
    return found[1].split(/ +/).map(mm);
  }
  try {
    const trim = box('TrimBox');
    const bleed = box('BleedBox');
    const media = box('MediaBox');
    if (!text.startsWith('%PDF') || !text.includes('/ColorSpace /DeviceRGB') || !text.includes('/Type /Page /Parent') || text.includes('ICC_PROFILE\0')) throw new Error();
    const size = points => [points[2]-points[0],points[3]-points[1]].map(value => value.toFixed(2)).join(' × ');
    const margins = [trim[0]-bleed[0],trim[1]-bleed[1],bleed[2]-trim[2],bleed[3]-trim[3]];
    output.textContent = 'Trim ' + size(trim) + ' mm · page ' + size(media) + ' mm · bleed L/B/R/T ' + margins.map(margin => margin.toFixed(2)).join(' / ') + ' mm · DeviceRGB';
  } catch { output.textContent = 'This file is outside the layout editor PDF format.'; }
};

contrast();
resolution();
ready();

'use strict';

const byId = id => document.getElementById(id);
const settings = window.layoutSettings;
const fields = byId('details');
const canvas = byId('canvas');
const markPaint = new Set(['fill','stroke','color','stroke-width','stroke-linecap','stroke-linejoin']);
const fontFamily = 'Space Grotesk, sans-serif';
const fontStyle = '@font-face{font-family:Space Grotesk;src:url(data:font/ttf;base64,' + settings.font + ');font-weight:300 700}';
const history = [];
const future = [];
let layout;
let active;
let drag;

function safe(value) {
  return String(value).replace(/[&<>"']/g, mark => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[mark]));
}

function photoData(value) {
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value || '');
}

function selected() {
  return layout.objects.find(object => object.id === active);
}

function message(text) {
  byId('status').textContent = text;
}

function snapshot() {
  return structuredClone(layout);
}

function buttons() {
  byId('undo').disabled = history.length === 0;
  byId('redo').disabled = future.length === 0;
}

function commit(previous) {
  history.push(previous);
  if (history.length > 25) history.shift();
  future.length = 0;
  buttons();
}

function geometry(trimmed = false) {
  const amount = trimmed ? layout.bleed : 0;
  return {x: amount, y: amount, width: layout.width - amount * 2, height: layout.height - amount * 2};
}

function svgObject(object, editing) {
  const {x, y, w, h, fill, size, weight, value, kind, id, align} = object;
  if (object.hidden) return '';
  const coords = 'x="' + x + '" y="' + y + '"';
  const box = coords + ' width="' + w + '" height="' + h + '"';
  const target = editing ? ' data-object="' + safe(id) + '"' : '';
  const colour = ' fill="' + safe(fill) + '"';
  let element = '';
  if (kind === 'text') {
    const lines = value.split(/\r?\n/);
    const text = lines.map((line,index) => '<tspan x="' + x + '" dy="' + (index ? size * 1.08 : 0) + '">' + safe(line) + '</tspan>').join('');
    element = '<text ' + coords + colour + ' font-family="' + fontFamily + '" font-size="' + size + '" font-weight="' + weight + '" text-anchor="' + align + '">' + text + '</text>';
  } else if (kind === 'photo') {
    const position = ['xMinYMin','xMidYMin','xMaxYMin','xMinYMid','xMidYMid','xMaxYMid','xMinYMax','xMidYMax','xMaxYMax'].includes(align) ? align : 'xMidYMid';
    const uploaded = object.source && photoData(object.source) ? object.source : '';
    if (uploaded) element = '<image ' + box + ' href="' + uploaded + '" xlink:href="' + uploaded + '" preserveAspectRatio="' + position + ' slice"/>';
    else if (editing) element = '<rect ' + box + ' fill="#aab9c4" fill-opacity=".4" stroke="#607282" stroke-width="' + (layout.bleed ? .3 : 2) + '" />';
  } else if (kind === 'mark') {
    const stock = Object.hasOwn(settings.marks,value);
    const mark = stock ? settings.marks[value] : object.mark;
    const paint = {color:fill, ...(stock ? {fill:'none'} : object.markAttributes)};
    const markup = Object.entries(paint).map(([key,value]) => ' ' + key + '="' + safe(value) + '"').join('');
    if (mark) element = '<svg ' + box + ' viewBox="0 0 128 128"' + markup + '>' + mark + '</svg>';
  } else {
    element = '<rect ' + box + colour + '/>';
  }
  return '<g' + target + ' inkscape:groupmode="layer" inkscape:label="' + safe(object.name) + '">' + element + '</g>';
}

function svgTemplate({editing = false, trimmed = false, saved = false} = {}) {
  const page = geometry(trimmed);
  const unit = layout.bleed && (saved || !trimmed) ? 'mm' : '';
  const view = [page.x,page.y,page.width,page.height].join(' ');
  const guideSize = layout.bleed ? .38 : 2;
  const rectangle = (margin, colour) => '<rect x="' + margin + '" y="' + margin + '" width="' + (layout.width-2*margin) + '" height="' + (layout.height-2*margin) + '" fill="none" stroke="' + colour + '" stroke-width="' + guideSize + '" stroke-dasharray="' + guideSize*5 + ' ' + guideSize*3 + '"/>';
  const grid = [1,2,3].map(step => {
    const x = page.width * step / 4;
    const y = page.height * step / 4;
    return '<path d="M' + x + ' 0V' + page.height + ' M0 ' + y + 'H' + page.width + '" stroke="#78a7bd" opacity=".55" stroke-width="' + guideSize + '"/>';
  }).join('');
  const guides = editing && byId('guides').checked ? '<g pointer-events="none">' + grid + (layout.bleed ? rectangle(layout.bleed,'#de5364') : '') + rectangle(layout.safe,'#2b9ea5') + '</g>' : '';
  const metadata = saved ? '<metadata id="welica-layout">' + safe(JSON.stringify(layout)) + '</metadata>' : '';
  const rendered = layout.objects.map(object => svgObject(object,editing)).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="' + page.width + unit + '" height="' + page.height + unit + '" viewBox="' + view + '" overflow="hidden"><style>' + fontStyle + '</style>' + metadata + rendered + guides + '</svg>';
}

function renderCanvas() {
  canvas.innerHTML = svgTemplate({editing:true});
  canvas.style.width = Math.min(640, 550 * layout.width/layout.height) + 'px';
}

function renderStack() {
  const list = byId('stack');
  list.replaceChildren();
  for (const object of [...layout.objects].reverse()) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = object.name + (object.hidden ? ' (hidden)' : '');
    button.setAttribute('aria-pressed',String(object.id === active));
    button.onclick = () => { active = object.id; renderControls(); };
    row.append(button);
    list.append(row);
  }
}

function property(label, key, type, choices) {
  const object = selected();
  const wrapper = document.createElement('label');
  const input = document.createElement(type === 'select' ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  if (type === 'select') {
    for (const [value,title] of choices) input.add(new Option(title,value));
  } else if (type !== 'textarea') {
    input.type = type;
    if (type === 'number') input.step = layout.bleed ? '0.1' : '1';
  }
  input.value = object[key];
  if (type === 'checkbox') input.checked = Boolean(object[key]);
  wrapper.append(label,input);
  fields.append(wrapper);
  input.onchange = () => {
    if (type === 'number' && (!Number.isFinite(input.valueAsNumber) || (['w','h','size'].includes(key) && input.valueAsNumber <= 0))) {
      input.value = object[key];
      return;
    }
    commit(snapshot());
    object[key] = type === 'checkbox' ? input.checked : type === 'number' ? input.valueAsNumber : input.value;
    if (key === 'fill' && object.kind === 'mark' && object.markAttributes) object.markAttributes.color = input.value;
    if (key === 'value' || key === 'name') renderStack();
    if (object.kind === 'photo' && (key === 'w' || key === 'h')) renderControls();
    if (key === 'hidden') renderStack();
    renderCanvas();
  };
}

function filePicker(label, handler, accept) {
  const wrapper = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.onchange = () => handler(input.files[0]);
  wrapper.append(label,input);
  fields.append(wrapper);
}

async function readImage(file) {
  if (!file || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP.');
  const reader = new FileReader();
  const result = await new Promise((resolve,reject) => { reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
  const image = new Image();
  image.src = result;
  await image.decode();
  return {source:result, original:file.name, pxWidth:image.naturalWidth, pxHeight:image.naturalHeight};
}

function ppi(object) {
  return Math.min(object.pxWidth / object.w, object.pxHeight / object.h) * 25.4;
}

function renderControls() {
  const object = selected();
  fields.replaceChildren();
  renderStack();
  byId('layerName').textContent = object ? object.name : 'Layer properties';
  byId('savePdf').hidden = !layout.bleed;
  if (!object) return;
  const unit = layout.bleed ? ' (mm)' : ' (px)';
  if (object.id === 'paper') { property('Colour','fill','color'); return; }
  property('X' + unit,'x','number');
  property('Y' + unit,'y','number');
  if (object.kind === 'text') {
    property('Text (Enter starts a new line)','value','textarea');
    property('Size' + unit,'size','number');
    property('Weight','weight','select',[[400,'Regular'],[500,'Medium'],[600,'Semibold'],[700,'Bold']]);
    property('Alignment','align','select',[['start','Left'],['middle','Centre'],['end','Right']]);
    property('Colour','fill','color');
  } else {
    property('Width' + unit,'w','number');
    property('Height' + unit,'h','number');
    if (object.kind === 'photo') {
      property('Crop anchor','align','select',[['xMinYMin','Top left'],['xMidYMin','Top centre'],['xMaxYMin','Top right'],['xMinYMid','Middle left'],['xMidYMid','Centre'],['xMaxYMid','Middle right'],['xMinYMax','Bottom left'],['xMidYMax','Bottom centre'],['xMaxYMax','Bottom right']]);
      filePicker('Choose photo', async file => {
        if (!file) return;
        try {
          const image = await readImage(file);
          commit(snapshot());
          Object.assign(object,image);
          message(image.original + ' · ' + image.pxWidth + ' × ' + image.pxHeight + ' px');
          renderCanvas();
          renderControls();
        } catch (error) { message(error.message); }
      },'.jpg,.jpeg,.png,.webp');
      if (object.original) {
        const info = document.createElement('p');
        info.className = 'small';
        info.textContent = object.original + ' · ' + object.pxWidth + ' × ' + object.pxHeight + ' px' + (layout.bleed ? ' · ' + ppi(object).toFixed(1) + ' effective ppi' : '');
        fields.append(info);
      }
    } else {
      property('Colour','fill','color');
    }
  }
  property('Hide this layer','hidden','checkbox');
}

function loadPreset(key) {
  layout = structuredClone(settings.presets[key]);
  active = layout.objects.find(object => object.kind === 'text').id;
  byId('filename').value = key;
  renderCanvas();
  renderControls();
}

function restore(state) {
  layout = state;
  if (!selected()) active = layout.objects.at(-1).id;
  buttons();
  renderCanvas();
  renderControls();
}

function moveLayer(delta) {
  const index = layout.objects.findIndex(object => object.id === active);
  const target = index + delta;
  if (index < 1 || target < 1 || target >= layout.objects.length) return;
  commit(snapshot());
  [layout.objects[index],layout.objects[target]] = [layout.objects[target],layout.objects[index]];
  renderCanvas();
  renderControls();
}

function add(kind) {
  commit(snapshot());
  const id = 'layer-' + Date.now() + '-' + layout.objects.length;
  const common = {id, x: layout.safe + 6, y:layout.safe + layout.height * .12, w:layout.width*.45, h:layout.height*.17, fill:settings.ink, hidden:false};
  const options = {
    text: {name:'Text',kind:'text',value:'New text',size:layout.width*.052,weight:600,align:'start'},
    rect: {name:'Shape',kind:'rect'},
    photo: {name:'Image frame',kind:'photo',align:'xMidYMid',source:''},
    mark: {name:'Mark',kind:'mark',w:layout.width*.12,h:layout.width*.12}
  };
  layout.objects.push({...common,...options[kind]});
  active = id;
  renderCanvas();
  renderControls();
}

function pngBlob(canvasElement) {
  return new Promise(resolve => canvasElement.toBlob(resolve,'image/png'));
}

async function raster(width,height,trimmed) {
  const markup = svgTemplate({trimmed});
  const url = URL.createObjectURL(new Blob([markup],{type:'image/svg+xml;charset=utf-8'}));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    output.getContext('2d').drawImage(image,0,0,width,height);
    return output;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function download(blob,extension) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const name = byId('filename').value.trim().replace(/[\\/:*?"<>|]/g,'-') || 'design';
  link.download = name + extension;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

// Canvas encodes sRGB pixels. Chrome may also attach an ICC APP2 segment.
function deviceRgbJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('The browser did not produce a JPEG.');
  }
  const signature = new TextEncoder().encode('ICC_PROFILE\0');
  const result = new Uint8Array(bytes.length);
  result.set(bytes.subarray(0, 2));
  let written = 2;
  let position = 2;
  while (position < bytes.length) {
    const start = position;
    if (bytes[position++] !== 0xff) throw new Error('Malformed JPEG marker.');
    while (bytes[position] === 0xff) position++;
    const marker = bytes[position++];
    if (marker === 0xda || marker === 0xd9) {
      result.set(bytes.subarray(start), written);
      return result.subarray(0, written + bytes.length - start);
    }
    const length = (bytes[position] << 8) | bytes[position + 1];
    const end = position + length;
    if (length < 2 || end > bytes.length) throw new Error('Malformed JPEG segment length.');
    const isProfile = marker === 0xe2 && length >= signature.length + 2 &&
      signature.every((byte, i) => bytes[position + 2 + i] === byte);
    if (!isProfile) {
      result.set(bytes.subarray(start, end), written);
      written += end - start;
    }
    position = end;
  }
  throw new Error('The JPEG ended before its image data.');
}

async function buildPdf() {
  const points = millimetres => (millimetres * 72 / 25.4).toFixed(6);
  const pixels = millimetres => Math.ceil(millimetres * 360 / 25.4);
  const [width,height] = [points(layout.width),points(layout.height)];
  const [inset,trimRight,trimTop] = [points(layout.bleed),points(layout.width-layout.bleed),points(layout.height-layout.bleed)];
  const image = await raster(pixels(layout.width),pixels(layout.height),false);
  const jpegBlob = await new Promise(resolve => image.toBlob(resolve,'image/jpeg',.98));
  const jpeg = deviceRgbJpeg(new Uint8Array(await jpegBlob.arrayBuffer()));
  const encode = string => new TextEncoder().encode(string);
  const content = 'q ' + width + ' 0 0 ' + height + ' 0 0 cm /Art Do Q\n';
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height + '] /BleedBox [0 0 ' + width + ' ' + height + '] /TrimBox [' + inset + ' ' + inset + ' ' + trimRight + ' ' + trimTop + '] /Resources << /XObject << /Art 4 0 R >> >> /Contents 5 0 R >>';
  const jpegSpec = '<< /Type /XObject /Subtype /Image /Width ' + image.width + ' /Height ' + image.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n';
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [page],
    [jpegSpec,jpeg,'\nendstream'],
    ['<< /Length ' + encode(content).length + ' >>\nstream\n' + content + 'endstream']
  ];
  const parts = [];
  const offsets = [];
  let position = 0;
  function append(part) {
    const value = typeof part === 'string' ? encode(part) : part;
    parts.push(value);
    position += value.length;
  }
  append('%PDF-1.4\n');
  append(new Uint8Array([37,226,227,207,211,10]));
  objects.forEach((object,index) => {
    offsets.push(position);
    append((index+1) + ' 0 obj\n');
    object.forEach(append);
    append('\nendobj\n');
  });
  const xref = position;
  append('xref\n0 6\n0000000000 65535 f \n');
  for (const offset of offsets) append(String(offset).padStart(10,'0') + ' 00000 n \n');
  append('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(parts,{type:'application/pdf'});
}

function canReadLayout(candidate) {
  const preset = Object.values(settings.presets).find(item => item.width === candidate.width && item.height === candidate.height && item.bleed === candidate.bleed && item.safe === candidate.safe);
  return preset && Array.isArray(candidate.objects) && candidate.objects.length > 0 && candidate.objects.length <= 100 && candidate.objects.every(item => {
    const common = typeof item.name === 'string' && /^[\w-]+$/.test(item.id) && /^#[0-9a-f]{6}$/i.test(item.fill) && [item.x,item.y,item.w,item.h].every(Number.isFinite);
    const mark = item.kind !== 'mark' || (typeof item.value === 'string' && Object.hasOwn(settings.marks,item.value)) || (
      typeof item.mark === 'string' && simpleMark(item.mark) &&
      (item.markAttributes === undefined || validMarkPaint(item.markAttributes))
    );
    return common && mark && ['rect','text','mark','photo'].includes(item.kind) && (item.kind !== 'text' || (typeof item.value === 'string' && ['start','middle','end'].includes(item.align) && Number.isFinite(item.size) && [400,500,600,700].includes(Number(item.weight))));
  });
}

function simpleMark(mark) {
  return mark.length < 14000 && /^<(path|rect|circle) [\w .,"#=\-]+\/>(<(path|rect|circle) [\w .,"#=\-]+\/>)*$/.test(mark) && !/\bon[a-z]+=|href|style/i.test(mark);
}

function validMarkPaint(attributes) {
  return attributes !== null && typeof attributes === 'object' && !Array.isArray(attributes) &&
    Object.entries(attributes).every(([name,value]) =>
      markPaint.has(name) && typeof value === 'string' && /^[\w .#-]+$/.test(value));
}

async function importMark(file) {
  const xml = new DOMParser().parseFromString(await file.text(),'image/svg+xml');
  const svg = xml.documentElement;
  const attrs = new Set(['d','x','y','cx','cy','r','rx','width','height','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin']);
  if (svg.localName !== 'svg' || svg.getAttribute('viewBox') !== '0 0 128 128') throw new Error();
  const markup = Array.from(svg.children,(node) => {
    if (!['path','rect','circle'].includes(node.localName) || node.children.length) throw new Error();
    const geometry = Array.from(node.attributes,(attr) => {
      if (!attrs.has(attr.name) || !/^[\w .,#-]+$/.test(attr.value)) throw new Error();
      return attr.name + '="' + attr.value + '"';
    });
    return '<' + node.localName + ' ' + geometry.join(' ') + '/>';
  }).join('');
  const paint = {};
  for (const attr of markPaint) {
    if (svg.hasAttribute(attr)) paint[attr] = svg.getAttribute(attr).trim();
  }
  // The supplied drawings declare the current colour in an inline style.
  // Copy only the supported paint properties and validate their values.
  for (const declaration of (svg.getAttribute('style') || '').split(';')) {
    const [name,value] = declaration.split(':').map(part => part.trim());
    if (markPaint.has(name) && value !== undefined) paint[name] = value;
  }
  if (!simpleMark(markup) || !validMarkPaint(paint)) throw new Error();
  return {markup,paint};
}

byId('open').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const fileText = await file.text();
    const xml = new DOMParser().parseFromString(fileText,'image/svg+xml');
    const candidate = JSON.parse(xml.documentElement.querySelector('#welica-layout').textContent);
    if (!canReadLayout(candidate)) throw new Error();
    commit(snapshot());
    restore(candidate);
    byId('filename').value = file.name.slice(0,-4);
    message('Saved layout reopened.');
  } catch {
    message('Choose an SVG saved with this project’s layout editor.');
  } finally { event.target.value = ''; }
};

byId('reset').onclick = () => {
  commit(snapshot());
  loadPreset(byId('preset').value);
  message('Fresh template loaded.');
};
byId('undo').onclick = () => { future.push(snapshot()); restore(history.pop()); };
byId('redo').onclick = () => { history.push(snapshot()); restore(future.pop()); };
byId('guides').onchange = renderCanvas;
byId('front').onclick = () => moveLayer(1);
byId('back').onclick = () => moveLayer(-1);
byId('addText').onclick = () => add('text');
byId('addBlock').onclick = () => add('rect');
byId('addPhoto').onclick = () => add('photo');
byId('addMark').onclick = () => byId('markFile').click();
byId('markFile').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const {markup,paint} = await importMark(file);
    add('mark');
    const object = selected();
    object.mark = markup;
    object.markAttributes = paint;
    if (/^#[0-9a-f]{6}$/i.test(paint.color || '')) object.fill = paint.color;
    object.name = file.name.replace(/\.svg$/i,'');
    renderCanvas();
    renderControls();
    message('Mark added.');
  } catch { message('Choose one of the supplied mark SVG files.'); }
  finally { event.target.value = ''; }
};
byId('remove').onclick = () => {
  if (!active || active === 'paper') return;
  commit(snapshot());
  layout.objects = layout.objects.filter(object => object.id !== active);
  active = layout.objects.at(-1).id;
  renderCanvas();
  renderControls();
};

byId('saveSvg').onclick = () => {
  download(new Blob([svgTemplate({saved:true})],{type:'image/svg+xml'}),'.svg');
  message('Editable SVG saved.');
};
byId('savePng').onclick = async () => {
  try {
    const {width,height} = geometry(true);
    const conversion = layout.bleed ? 4 : 1;
    const output = await raster(Math.round(width*conversion),Math.round(height*conversion),true);
    download(await pngBlob(output),'.png');
    message('PNG exported · ' + output.width + ' × ' + output.height + ' px');
  } catch (error) { message(error.message); }
};
byId('savePdf').onclick = async () => {
  const button = byId('savePdf');
  button.disabled = true;
  try {
    download(await buildPdf(),'.pdf');
    message('Print PDF exported · RGB · 360 ppi');
  } catch (error) { message(error.message); }
  finally { button.disabled = false; }
};

function pointerPosition(event) {
  const svg = canvas.querySelector('svg');
  return new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
}
canvas.onpointerdown = event => {
  const id = event.target.closest('[data-object]')?.dataset.object;
  if (!id || id === 'paper') return;
  active = id;
  renderControls();
  drag = {start:pointerPosition(event), previous:snapshot()};
  canvas.setPointerCapture(event.pointerId);
};
canvas.onpointermove = event => {
  if (!drag) return;
  const object = selected();
  const initial = drag.previous.objects.find(item => item.id === active);
  const point = pointerPosition(event);
  const precision = layout.bleed ? 10 : 1;
  object.x = Math.round((initial.x + point.x-drag.start.x)*precision)/precision;
  object.y = Math.round((initial.y + point.y-drag.start.y)*precision)/precision;
  renderCanvas();
};
function endDrag() {
  if (!drag) return;
  const initial = drag.previous.objects.find(item => item.id === active);
  const object = selected();
  if (initial.x !== object.x || initial.y !== object.y) commit(drag.previous);
  drag = null;
  renderControls();
}
canvas.onpointerup = endDrag;
canvas.onpointercancel = endDrag;

byId('heading').textContent = settings.title;
for (const [key,preset] of Object.entries(settings.presets)) byId('preset').add(new Option(preset.name,key));
const documentFont = document.createElement('style');
documentFont.textContent = fontStyle;
document.head.append(documentFont);
loadPreset(Object.keys(settings.presets)[0]);

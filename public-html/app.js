'use strict';

// ---------- Form fields ----------

class BaseField {
  // A half-width field sits beside the next half-width field on wide screens.
  constructor(name, label, { half = false } = {}) {
    if (new.target === BaseField) throw new TypeError('BaseField is abstract');
    this.name = name;
    this.label = label;
    this.half = half;
    this.input = null;
  }

  createInput() {
    throw new Error('createInput() not implemented');
  }

  createElement() {
    const wrapper = document.createElement('label');
    wrapper.className = 'field';
    wrapper.classList.toggle('half', this.half);
    const caption = document.createElement('span');
    caption.textContent = this.label;
    this.input = this.createInput();
    this.input.name = this.name;
    wrapper.append(caption, this.input);
    return wrapper;
  }

  readValue() {
    return this.input.value.trim();
  }
}

class TextField extends BaseField {
  constructor(name, label, { type = 'text', placeholder = '', inputMode = '', half = false } = {}) {
    super(name, label, { half });
    this.type = type;
    this.placeholder = placeholder;
    this.inputMode = inputMode;
  }

  createInput() {
    const input = document.createElement('input');
    input.type = this.type;
    input.placeholder = this.placeholder;
    input.spellcheck = false;
    if (this.inputMode) input.inputMode = this.inputMode;
    return input;
  }
}

class TextAreaField extends BaseField {
  constructor(name, label, placeholder = '') {
    super(name, label);
    this.placeholder = placeholder;
  }

  createInput() {
    const textarea = document.createElement('textarea');
    textarea.placeholder = this.placeholder;
    return textarea;
  }

  // Free text is encoded verbatim: leading/trailing whitespace may be intentional.
  readValue() {
    return this.input.value;
  }
}

class SelectField extends BaseField {
  constructor(name, label, options) {
    super(name, label);
    this.options = options;
  }

  createInput() {
    const select = document.createElement('select');
    for (const [value, text] of this.options) select.add(new Option(text, value));
    return select;
  }
}

class CheckboxField extends BaseField {
  createElement() {
    const wrapper = super.createElement();
    wrapper.classList.add('checkbox');
    wrapper.append(wrapper.firstChild);
    return wrapper;
  }

  createInput() {
    const input = document.createElement('input');
    input.type = 'checkbox';
    return input;
  }

  readValue() {
    return this.input.checked;
  }
}

// ---------- QR content types ----------

// Escaping shared by the MECARD-style WIFI: payload.
function escapeMeCardValue(value) {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

function escapeVCardValue(value) {
  return value.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
}

class BaseQrType {
  constructor(id, label) {
    if (new.target === BaseQrType) throw new TypeError('BaseQrType is abstract');
    this.id = id;
    this.label = label;
    this.fields = this.createFields();
  }

  createFields() {
    throw new Error('createFields() not implemented');
  }

  // Returns '' when there is nothing worth encoding yet.
  encode(values) {
    throw new Error('encode() not implemented');
  }

  // Built once and reused, so switching tabs keeps what was typed.
  getElements() {
    this.elements ??= this.fields.map((field) => field.createElement());
    return this.elements;
  }

  readValues() {
    return Object.fromEntries(this.fields.map((field) => [field.name, field.readValue()]));
  }

  createPayload() {
    return this.encode(this.readValues());
  }
}

class UrlQrType extends BaseQrType {
  constructor() { super('url', 'URL'); }

  createFields() {
    return [new TextField('url', 'Website', { type: 'url', placeholder: 'example.com', inputMode: 'url' })];
  }

  encode({ url }) {
    if (!url) return '';
    return /^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`;
  }
}

class TextQrType extends BaseQrType {
  constructor() { super('text', 'Text'); }

  createFields() {
    return [new TextAreaField('text', 'Content', 'Paste anything…')];
  }

  encode({ text }) {
    return text;
  }
}

class WifiQrType extends BaseQrType {
  constructor() { super('wifi', 'Wi-Fi'); }

  createFields() {
    return [
      new TextField('ssid', 'Network name (SSID)'),
      new TextField('password', 'Password'),
      new SelectField('security', 'Security', [['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP'], ['nopass', 'None']]),
      new CheckboxField('hidden', 'Hidden network'),
    ];
  }

  encode({ ssid, password, security, hidden }) {
    if (!ssid) return '';
    const parts = [`T:${security}`, `S:${escapeMeCardValue(ssid)}`];
    if (security !== 'nopass') parts.push(`P:${escapeMeCardValue(password)}`);
    if (hidden) parts.push('H:true');
    return `WIFI:${parts.join(';')};;`;
  }
}

class EmailQrType extends BaseQrType {
  constructor() { super('email', 'Email'); }

  createFields() {
    return [
      new TextField('to', 'To', { type: 'email', placeholder: 'name@example.com', inputMode: 'email' }),
      new TextField('subject', 'Subject'),
      new TextAreaField('body', 'Message'),
    ];
  }

  encode({ to, subject, body }) {
    if (!to) return '';
    const query = new URLSearchParams();
    if (subject) query.set('subject', subject);
    if (body) query.set('body', body);
    // URLSearchParams encodes spaces as "+", which mail clients show literally.
    const queryString = query.toString().replace(/\+/g, '%20');
    return `mailto:${to}${queryString ? `?${queryString}` : ''}`;
  }
}

function normalizePhoneNumber(number) {
  return number.replace(/[^\d+*#]/g, '');
}

class PhoneQrType extends BaseQrType {
  constructor() { super('phone', 'Phone'); }

  createFields() {
    return [new TextField('number', 'Phone number', { type: 'tel', placeholder: '+1 555 123 4567', inputMode: 'tel' })];
  }

  encode({ number }) {
    const phone = normalizePhoneNumber(number);
    return phone ? `tel:${phone}` : '';
  }
}

class SmsQrType extends BaseQrType {
  constructor() { super('sms', 'SMS'); }

  createFields() {
    return [
      new TextField('number', 'Phone number', { type: 'tel', placeholder: '+1 555 123 4567', inputMode: 'tel' }),
      new TextAreaField('message', 'Message'),
    ];
  }

  encode({ number, message }) {
    const phone = normalizePhoneNumber(number);
    return phone ? `SMSTO:${phone}:${message}` : '';
  }
}

class ContactQrType extends BaseQrType {
  constructor() { super('contact', 'Contact'); }

  createFields() {
    return [
      new TextField('firstName', 'First name', { half: true }),
      new TextField('lastName', 'Last name', { half: true }),
      new TextField('phone', 'Phone', { type: 'tel', inputMode: 'tel', half: true }),
      new TextField('email', 'Email', { type: 'email', inputMode: 'email', half: true }),
      new TextField('organization', 'Organization', { half: true }),
      new TextField('title', 'Job title', { half: true }),
      new TextField('website', 'Website', { type: 'url', inputMode: 'url' }),
    ];
  }

  encode({ firstName, lastName, phone, email, organization, title, website }) {
    const fullName = [firstName, lastName].filter(Boolean).join(' ');
    if (!fullName && !organization) return '';
    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `N:${escapeVCardValue(lastName)};${escapeVCardValue(firstName)};;;`,
      `FN:${escapeVCardValue(fullName || organization)}`,
    ];
    if (organization) lines.push(`ORG:${escapeVCardValue(organization)}`);
    if (title) lines.push(`TITLE:${escapeVCardValue(title)}`);
    if (phone) lines.push(`TEL;TYPE=CELL:${normalizePhoneNumber(phone)}`);
    if (email) lines.push(`EMAIL:${escapeVCardValue(email)}`);
    if (website) lines.push(`URL:${escapeVCardValue(website)}`);
    lines.push('END:VCARD');
    return lines.join('\r\n');
  }
}

class LocationQrType extends BaseQrType {
  constructor() { super('location', 'Location'); }

  createFields() {
    return [
      new TextField('latitude', 'Latitude', { placeholder: '40.7128', inputMode: 'decimal' }),
      new TextField('longitude', 'Longitude', { placeholder: '-74.0060', inputMode: 'decimal' }),
    ];
  }

  encode({ latitude, longitude }) {
    const lat = Number(latitude);
    const lon = Number(longitude);
    const isValid = latitude && longitude && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    return isValid ? `geo:${lat},${lon}` : '';
  }
}

// ---------- Geometry ----------

const QUIET_ZONE = 4;
const FINDER_SIZE = 7;
const PNG_TARGET_SIZE = 1024;

// Keeps path strings short: coordinates never need more than three decimals.
function formatNumber(value) {
  return Math.round(value * 1000) / 1000;
}

// Paths use the nonzero fill rule: shapes wind clockwise, holes counter-clockwise.
function rectPath(x, y, width, height, clockwise = true) {
  const [n, w, h] = [formatNumber, formatNumber(width), formatNumber(height)];
  return clockwise
    ? `M${n(x)} ${n(y)}h${w}v${h}h${-w}z`
    : `M${n(x)} ${n(y)}v${h}h${w}v${-h}z`;
}

// radii: [topLeft, topRight, bottomRight, bottomLeft]
function roundedRectPath(x, y, width, height, radii, clockwise = true) {
  const n = formatNumber;
  const [tl, tr, br, bl] = radii;
  const arc = (r, sweep, toX, toY) => (r > 0 ? `A${n(r)} ${n(r)} 0 0 ${sweep} ${n(toX)} ${n(toY)}` : `L${n(toX)} ${n(toY)}`);
  const right = x + width;
  const bottom = y + height;
  return clockwise
    ? `M${n(x + tl)} ${n(y)}H${n(right - tr)}${arc(tr, 1, right, y + tr)}V${n(bottom - br)}${arc(br, 1, right - br, bottom)}`
      + `H${n(x + bl)}${arc(bl, 1, x, bottom - bl)}V${n(y + tl)}${arc(tl, 1, x + tl, y)}z`
    : `M${n(x + tl)} ${n(y)}${arc(tl, 0, x, y + tl)}V${n(bottom - bl)}${arc(bl, 0, x + bl, bottom)}`
      + `H${n(right - br)}${arc(br, 0, right, bottom - br)}V${n(y + tr)}${arc(tr, 0, right - tr, y)}z`;
}

function circlePath(centreX, centreY, radius, clockwise = true) {
  const n = formatNumber;
  const sweep = clockwise ? 1 : 0;
  return `M${n(centreX - radius)} ${n(centreY)}a${n(radius)} ${n(radius)} 0 1 ${sweep} ${n(radius * 2)} 0`
    + `a${n(radius)} ${n(radius)} 0 1 ${sweep} ${n(-radius * 2)} 0z`;
}

class QrMatrix {
  constructor(qr) {
    this.qr = qr;
    this.moduleCount = qr.getModuleCount();
  }

  isFinder(row, col) {
    const far = this.moduleCount - FINDER_SIZE;
    return (row < FINDER_SIZE && (col < FINDER_SIZE || col >= far)) || (row >= far && col < FINDER_SIZE);
  }

  // Dark modules outside the finder patterns, which finder shapes draw separately.
  isDataDark(row, col) {
    const inside = row >= 0 && col >= 0 && row < this.moduleCount && col < this.moduleCount;
    return inside && this.qr.isDark(row, col) && !this.isFinder(row, col);
  }

  // Top-left corners of the three finder patterns, in drawing coordinates.
  getFinderOrigins() {
    const far = this.moduleCount - FINDER_SIZE + QUIET_ZONE;
    return [[QUIET_ZONE, QUIET_ZONE], [far, QUIET_ZONE], [QUIET_ZONE, far]];
  }
}

// ---------- Module shapes ----------

class BaseModuleShape {
  constructor(label, isRectilinear) {
    if (new.target === BaseModuleShape) throw new TypeError('BaseModuleShape is abstract');
    this.label = label;
    this.isRectilinear = isRectilinear;
  }

  buildPath(matrix) {
    throw new Error('buildPath() not implemented');
  }
}

// Draws each horizontal run of dark modules as one shape, which keeps the path short.
class BaseRunModuleShape extends BaseModuleShape {
  // Radius of a run's outer corners, in modules.
  getCornerRadius() {
    throw new Error('getCornerRadius() not implemented');
  }

  buildPath(matrix) {
    const parts = [];
    for (let row = 0; row < matrix.moduleCount; row++) {
      let col = 0;
      while (col < matrix.moduleCount) {
        if (!matrix.isDataDark(row, col)) { col++; continue; }
        const start = col;
        while (matrix.isDataDark(row, col)) col++;
        parts.push(this.buildRunPath(matrix, row, start, col));
      }
    }
    return parts.join('');
  }

  buildRunPath(matrix, row, start, end) {
    const x = start + QUIET_ZONE;
    const y = row + QUIET_ZONE;
    const radius = this.getCornerRadius();
    if (radius === 0) return rectPath(x, y, end - start, 1);
    // Only corners with no dark module above/below get rounded, so touching modules stay joined.
    const roundIfOpen = (neighbourRow, neighbourCol) => (matrix.isDataDark(neighbourRow, neighbourCol) ? 0 : radius);
    return roundedRectPath(x, y, end - start, 1, [
      roundIfOpen(row - 1, start),
      roundIfOpen(row - 1, end - 1),
      roundIfOpen(row + 1, end - 1),
      roundIfOpen(row + 1, start),
    ]);
  }
}

class SquareModuleShape extends BaseRunModuleShape {
  constructor() { super('Square', true); }

  getCornerRadius() { return 0; }
}

class RoundedModuleShape extends BaseRunModuleShape {
  constructor() { super('Rounded', false); }

  getCornerRadius() { return 0.5; }
}

class DotModuleShape extends BaseModuleShape {
  constructor() { super('Dots', false); }

  buildPath(matrix) {
    const parts = [];
    for (let row = 0; row < matrix.moduleCount; row++) {
      for (let col = 0; col < matrix.moduleCount; col++) {
        if (matrix.isDataDark(row, col)) parts.push(circlePath(col + QUIET_ZONE + 0.5, row + QUIET_ZONE + 0.5, 0.45));
      }
    }
    return parts.join('');
  }
}

// ---------- Finder (corner) shapes ----------

class BaseFinderShape {
  constructor(label, isRectilinear) {
    if (new.target === BaseFinderShape) throw new TypeError('BaseFinderShape is abstract');
    this.label = label;
    this.isRectilinear = isRectilinear;
  }

  // A 7×7 ring around a 3×3 centre, with its top-left corner at (x, y).
  buildFinderPath(x, y) {
    throw new Error('buildFinderPath() not implemented');
  }

  buildPath(matrix) {
    return matrix.getFinderOrigins().map(([x, y]) => this.buildFinderPath(x, y)).join('');
  }
}

class SquareFinderShape extends BaseFinderShape {
  constructor() { super('Square', true); }

  buildFinderPath(x, y) {
    return rectPath(x, y, 7, 7) + rectPath(x + 1, y + 1, 5, 5, false) + rectPath(x + 2, y + 2, 3, 3);
  }
}

class RoundedFinderShape extends BaseFinderShape {
  constructor() { super('Rounded', false); }

  buildFinderPath(x, y) {
    const corners = (radius) => [radius, radius, radius, radius];
    return roundedRectPath(x, y, 7, 7, corners(2))
      + roundedRectPath(x + 1, y + 1, 5, 5, corners(1.2), false)
      + roundedRectPath(x + 2, y + 2, 3, 3, corners(0.9));
  }
}

class CircleFinderShape extends BaseFinderShape {
  constructor() { super('Circle', false); }

  buildFinderPath(x, y) {
    const [centreX, centreY] = [x + 3.5, y + 3.5];
    return circlePath(centreX, centreY, 3.5) + circlePath(centreX, centreY, 2.5, false) + circlePath(centreX, centreY, 1.5);
  }
}

// ---------- Style ----------

// Below this contrast ratio against the background, phone cameras start to miss modules.
const MIN_SCAN_CONTRAST = 3;

function getRelativeLuminance(hexColor) {
  const channels = [1, 3, 5].map((index) => parseInt(hexColor.slice(index, index + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function getContrastRatio(firstColor, secondColor) {
  const [lighter, darker] = [getRelativeLuminance(firstColor), getRelativeLuminance(secondColor)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

class QrStyle {
  constructor({ moduleColor, finderColor, backgroundColor, moduleShape, finderShape }) {
    this.moduleColor = moduleColor;
    this.finderColor = finderColor;
    this.backgroundColor = backgroundColor;
    this.moduleShape = moduleShape;
    this.finderShape = finderShape;
  }

  // Square-only codes stay pixel-sharp; curves need anti-aliasing.
  getShapeRendering() {
    return this.moduleShape.isRectilinear && this.finderShape.isRectilinear ? 'crispEdges' : 'auto';
  }

  findScanWarning() {
    const background = getRelativeLuminance(this.backgroundColor);
    const foregrounds = [this.moduleColor, this.finderColor];
    if (foregrounds.some((color) => getRelativeLuminance(color) > background)) {
      return "Light-on-dark codes don't scan in some apps.";
    }
    if (foregrounds.some((color) => getContrastRatio(color, this.backgroundColor) < MIN_SCAN_CONTRAST)) {
      return 'Low contrast: this may not scan reliably.';
    }
    return '';
  }
}

// ---------- Logo ----------

// A logo hides the centre modules, so it needs the highest error correction to stay scannable.
const LOGO_ERROR_CORRECTION = 'H';
// Share of the code's width the logo covers; ~5% of the area, well inside level H's 30% budget.
const LOGO_SIZE_RATIO = 0.22;
// Uploads are downscaled once so exports stay small and redraws stay fast.
const LOGO_MAX_PIXELS = 512;

class Rectangle {
  constructor(x, y, width, height) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }
}

class LogoOverlay {
  constructor(dataUrl, image) {
    this.dataUrl = dataUrl;
    this.image = image;
  }

  static async loadFile(file) {
    const source = await LogoOverlay.loadImage(URL.createObjectURL(file));
    URL.revokeObjectURL(source.src);
    const scale = Math.min(1, LOGO_MAX_PIXELS / Math.max(source.naturalWidth, source.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    return new LogoOverlay(dataUrl, await LogoOverlay.loadImage(dataUrl));
  }

  static loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Not a readable image'));
      image.src = url;
    });
  }

  // In module units: the image fitted into a centred square, aspect ratio kept.
  computeImage(symbol) {
    const span = symbol.moduleCount * LOGO_SIZE_RATIO;
    const aspect = this.image.naturalWidth / this.image.naturalHeight;
    const width = aspect >= 1 ? span : span * aspect;
    const height = aspect >= 1 ? span / aspect : span;
    const centre = QUIET_ZONE + symbol.moduleCount / 2;
    return new Rectangle(centre - width / 2, centre - height / 2, width, height);
  }

  // The backing behind the image: at least half a module of padding, snapped
  // outward to whole modules so no module is left partly covered.
  computeBackground(symbol) {
    const image = this.computeImage(symbol);
    const left = Math.floor(image.x - 0.5);
    const top = Math.floor(image.y - 0.5);
    const right = Math.ceil(image.x + image.width + 0.5);
    const bottom = Math.ceil(image.y + image.height + 0.5);
    return new Rectangle(left, top, right - left, bottom - top);
  }

  createSvgMarkup(symbol) {
    const background = this.computeBackground(symbol);
    const image = this.computeImage(symbol);
    return `<rect x="${background.x}" y="${background.y}" width="${background.width}" height="${background.height}" fill="${symbol.style.backgroundColor}"/>`
      + `<image href="${this.dataUrl}" x="${image.x}" y="${image.y}" width="${image.width}" height="${image.height}"/>`;
  }

  // Expects a context already scaled to module units.
  draw(context, symbol) {
    const background = this.computeBackground(symbol);
    const image = this.computeImage(symbol);
    context.fillStyle = symbol.style.backgroundColor;
    context.fillRect(background.x, background.y, background.width, background.height);
    context.drawImage(this.image, image.x, image.y, image.width, image.height);
  }
}

// ---------- Symbol ----------

class QrSymbol {
  constructor(payload, errorCorrection, style, logo) {
    const qr = qrcode(0, errorCorrection);
    qr.addData(payload, 'Byte');
    qr.make();
    const matrix = new QrMatrix(qr);
    this.style = style;
    this.logo = logo;
    this.moduleCount = matrix.moduleCount;
    this.size = this.moduleCount + QUIET_ZONE * 2;
    this.modulePath = style.moduleShape.buildPath(matrix);
    this.finderPath = style.finderShape.buildPath(matrix);
  }

  createSvgMarkup() {
    const { style, size } = this;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="${style.getShapeRendering()}">`
      + `<rect width="${size}" height="${size}" fill="${style.backgroundColor}"/>`
      + `<path fill="${style.moduleColor}" d="${this.modulePath}"/>`
      + `<path fill="${style.finderColor}" d="${this.finderPath}"/>`
      + (this.logo ? this.logo.createSvgMarkup(this) : '')
      + '</svg>\n';
  }

  createPngBlob() {
    const { style, size } = this;
    const scale = Math.max(1, Math.ceil(PNG_TARGET_SIZE / size));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * scale;
    const context = canvas.getContext('2d');
    context.scale(scale, scale);
    context.fillStyle = style.backgroundColor;
    context.fillRect(0, 0, size, size);
    context.fillStyle = style.moduleColor;
    context.fill(new Path2D(this.modulePath));
    context.fillStyle = style.finderColor;
    context.fill(new Path2D(this.finderPath));
    this.logo?.draw(context, this);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }
}

function downloadBlob(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function setRectangleAttributes(element, rectangle) {
  element.setAttribute('x', rectangle.x);
  element.setAttribute('y', rectangle.y);
  element.setAttribute('width', rectangle.width);
  element.setAttribute('height', rectangle.height);
}

// ---------- Controls ----------

// A row of toggle buttons where exactly one item is selected. Items need a `label`.
class ChipGroup {
  constructor(container, items, onSelect) {
    this.items = items;
    this.onSelect = onSelect;
    this.selected = null;
    this.buttons = new Map();
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.label;
      button.addEventListener('click', () => this.select(item));
      this.buttons.set(item, button);
      container.append(button);
    }
  }

  select(item) {
    this.selected = item;
    for (const [candidate, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(candidate === item));
    }
    this.onSelect(item);
  }
}

class TabPane {
  constructor(element) {
    this.element = element;
    this.label = element.dataset.label;
  }
}

const DEFAULT_COLORS = { module: '#000000', finder: '#000000', background: '#ffffff' };

class StyleControls {
  constructor(moduleShapes, finderShapes, onChange) {
    this.onChange = onChange;
    this.colorInputs = {
      module: document.getElementById('color-module'),
      finder: document.getElementById('color-finder'),
      background: document.getElementById('color-background'),
    };
    this.moduleShapes = new ChipGroup(document.getElementById('module-shapes'), moduleShapes, onChange);
    this.finderShapes = new ChipGroup(document.getElementById('finder-shapes'), finderShapes, onChange);
    for (const input of Object.values(this.colorInputs)) input.addEventListener('input', onChange);
    document.getElementById('style-reset').addEventListener('click', () => this.reset());
  }

  reset() {
    for (const [key, input] of Object.entries(this.colorInputs)) input.value = DEFAULT_COLORS[key];
    this.moduleShapes.select(this.moduleShapes.items[0]);
    this.finderShapes.select(this.finderShapes.items[0]);
  }

  readStyle() {
    return new QrStyle({
      moduleColor: this.colorInputs.module.value,
      finderColor: this.colorInputs.finder.value,
      backgroundColor: this.colorInputs.background.value,
      moduleShape: this.moduleShapes.selected,
      finderShape: this.finderShapes.selected,
    });
  }
}

// ---------- App ----------

class QrApp {
  constructor({ types, moduleShapes, finderShapes }) {
    this.types = types;
    this.moduleShapes = moduleShapes;
    this.finderShapes = finderShapes;
    this.activeType = null;
    this.symbol = null;
    this.logo = null;
    this.chosenErrorCorrection = null;
    this.renderQueued = false;
    this.elements = {
      tabs: document.getElementById('tabs'),
      types: document.getElementById('types'),
      fields: document.getElementById('fields'),
      ecc: document.getElementById('ecc'),
      eccNote: document.getElementById('ecc-note'),
      logoInput: document.getElementById('logo-input'),
      logoName: document.getElementById('logo-name'),
      logoRemove: document.getElementById('logo-remove'),
      code: document.getElementById('code'),
      svg: document.getElementById('qr'),
      background: document.getElementById('qr-bg'),
      modules: document.getElementById('qr-modules'),
      finders: document.getElementById('qr-finders'),
      logoBackground: document.getElementById('qr-logo-bg'),
      logoImage: document.getElementById('qr-logo'),
      status: document.getElementById('status'),
      downloadPng: document.getElementById('download-png'),
      downloadSvg: document.getElementById('download-svg'),
      copyPng: document.getElementById('copy-png'),
    };
  }

  start() {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    this.styleControls = new StyleControls(this.moduleShapes, this.finderShapes, () => this.queueRender());
    this.styleControls.reset();
    const panes = [...document.querySelectorAll('[data-pane]')].map((element) => new TabPane(element));
    new ChipGroup(this.elements.tabs, panes, (pane) => this.showPane(panes, pane)).select(panes[0]);
    new ChipGroup(this.elements.types, this.types, (type) => this.selectType(type)).select(this.types[0]);
    this.bindEvents();
  }

  bindEvents() {
    const { fields, ecc, logoInput, logoRemove, downloadPng, downloadSvg, copyPng } = this.elements;
    fields.addEventListener('input', () => this.queueRender());
    fields.addEventListener('submit', (event) => event.preventDefault());
    ecc.addEventListener('change', () => this.queueRender());
    logoInput.addEventListener('change', () => this.loadLogo(logoInput.files[0]));
    logoRemove.addEventListener('click', () => this.setLogo(null, ''));
    downloadPng.addEventListener('click', () => this.downloadPng());
    downloadSvg.addEventListener('click', () => this.downloadSvg());
    copyPng.addEventListener('click', () => this.copyPng());
  }

  showPane(panes, shown) {
    for (const pane of panes) pane.element.hidden = pane !== shown;
  }

  selectType(type) {
    this.activeType = type;
    this.elements.fields.replaceChildren(...type.getElements());
    type.fields[0].input.focus();
    this.render();
  }

  async loadLogo(file) {
    if (!file) return;
    try {
      this.setLogo(await LogoOverlay.loadFile(file), file.name);
    } catch {
      this.setLogo(null, '');
      this.setStatus("That file couldn't be read as an image.", 'error');
    }
  }

  setLogo(logo, name) {
    const { ecc, eccNote, logoInput, logoName, logoRemove, logoImage } = this.elements;
    this.logo = logo;
    logoInput.value = '';
    logoName.textContent = logo ? name : 'None';
    logoRemove.hidden = !logo;
    // Show the level actually used while a logo forces it, and restore the user's pick after.
    if (logo && !ecc.disabled) this.chosenErrorCorrection = ecc.value;
    if (!logo && ecc.disabled) ecc.value = this.chosenErrorCorrection;
    if (logo) ecc.value = LOGO_ERROR_CORRECTION;
    ecc.disabled = Boolean(logo);
    eccNote.hidden = !logo;
    if (logo) logoImage.setAttribute('href', logo.dataUrl);
    this.render();
  }

  // Coalesces bursts of input events (e.g. a large paste) into one render per frame.
  queueRender() {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  render() {
    if (!this.activeType) return;
    const payload = this.activeType.createPayload();
    this.symbol = null;
    if (!payload) {
      this.showSymbol(null);
      this.setStatus('');
      return;
    }
    const style = this.styleControls.readStyle();
    try {
      this.symbol = new QrSymbol(payload, this.elements.ecc.value, style, this.logo);
    } catch (error) {
      const advice = this.logo ? 'Shorten it or remove the logo.' : 'Shorten it or lower error correction.';
      this.showSymbol(null);
      this.setStatus(`Too much data for a QR code. ${advice}`, 'error');
      return;
    }
    this.showSymbol(this.symbol);
    const warning = style.findScanWarning();
    const size = `${this.symbol.moduleCount}×${this.symbol.moduleCount} modules · ${new TextEncoder().encode(payload).length} bytes`;
    this.setStatus(warning || size, warning ? 'warning' : '');
  }

  setStatus(message, kind = '') {
    const { status } = this.elements;
    status.textContent = message;
    status.classList.toggle('error', kind === 'error');
    status.classList.toggle('warning', kind === 'warning');
  }

  showSymbol(symbol) {
    const { code, svg, background, modules, finders, logoBackground, logoImage, downloadPng, downloadSvg, copyPng } = this.elements;
    code.classList.toggle('empty', !symbol);
    for (const button of [downloadPng, downloadSvg, copyPng]) button.disabled = !symbol;
    if (!symbol) return;
    const { style, size } = symbol;
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('shape-rendering', style.getShapeRendering());
    background.setAttribute('width', size);
    background.setAttribute('height', size);
    background.setAttribute('fill', style.backgroundColor);
    modules.setAttribute('d', symbol.modulePath);
    modules.setAttribute('fill', style.moduleColor);
    finders.setAttribute('d', symbol.finderPath);
    finders.setAttribute('fill', style.finderColor);
    logoBackground.toggleAttribute('hidden', !symbol.logo);
    logoImage.toggleAttribute('hidden', !symbol.logo);
    if (!symbol.logo) return;
    logoBackground.setAttribute('fill', style.backgroundColor);
    setRectangleAttributes(logoBackground, symbol.logo.computeBackground(symbol));
    setRectangleAttributes(logoImage, symbol.logo.computeImage(symbol));
  }

  async downloadPng() {
    downloadBlob(await this.symbol.createPngBlob(), `qr-${this.activeType.id}.png`);
  }

  downloadSvg() {
    downloadBlob(new Blob([this.symbol.createSvgMarkup()], { type: 'image/svg+xml' }), `qr-${this.activeType.id}.svg`);
  }

  async copyPng() {
    const { copyPng } = this.elements;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.symbol.createPngBlob() })]);
      copyPng.textContent = 'Copied';
    } catch {
      copyPng.textContent = 'Copy failed';
    }
    setTimeout(() => { copyPng.textContent = 'Copy'; }, 1500);
  }
}

new QrApp({
  types: [
    new UrlQrType(),
    new TextQrType(),
    new WifiQrType(),
    new EmailQrType(),
    new PhoneQrType(),
    new SmsQrType(),
    new ContactQrType(),
    new LocationQrType(),
  ],
  moduleShapes: [new SquareModuleShape(), new RoundedModuleShape(), new DotModuleShape()],
  finderShapes: [new SquareFinderShape(), new RoundedFinderShape(), new CircleFinderShape()],
}).start();

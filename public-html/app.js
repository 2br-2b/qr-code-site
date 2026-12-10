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

  // What the field would hold in the example code shown before anything is typed.
  readExampleValue() {
    return this.readValue();
  }
}

// A typed-in field whose placeholder doubles as the example value.
class BaseTextInputField extends BaseField {
  constructor(name, label, { placeholder = '', half = false } = {}) {
    super(name, label, { half });
    if (new.target === BaseTextInputField) throw new TypeError('BaseTextInputField is abstract');
    this.placeholder = placeholder;
  }

  readExampleValue() {
    return this.readValue() || this.placeholder;
  }
}

class TextField extends BaseTextInputField {
  constructor(name, label, { type = 'text', placeholder = '', inputMode = '', half = false } = {}) {
    super(name, label, { placeholder, half });
    this.type = type;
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

class TextAreaField extends BaseTextInputField {
  constructor(name, label, placeholder = '') {
    super(name, label, { placeholder });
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

  readValues(readField = (field) => field.readValue()) {
    return Object.fromEntries(this.fields.map((field) => [field.name, readField(field)]));
  }

  createPayload() {
    return this.encode(this.readValues());
  }

  // Built from the placeholders; '' when this type has none worth encoding.
  createExamplePayload() {
    return this.encode(this.readValues((field) => field.readExampleValue()));
  }
}

class UrlQrType extends BaseQrType {
  constructor() { super('url', 'URL'); }

  createFields() {
    return [new TextField('url', 'Website', { type: 'url', placeholder: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', inputMode: 'url' })];
  }

  encode({ url }) {
    if (!url) return '';
    return /^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`;
  }
}

class TextQrType extends BaseQrType {
  constructor() { super('text', 'Text'); }

  createFields() {
    return [new TextAreaField('text', 'Content', 'It was a dark and stormy night')];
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
      new TextField('to', 'To', { type: 'email', inputMode: 'email' }),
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
    return [new TextField('number', 'Phone number', { type: 'tel', inputMode: 'tel' })];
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
      new TextField('number', 'Phone number', { type: 'tel', inputMode: 'tel' }),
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
      new TextField('latitude', 'Latitude', { inputMode: 'decimal' }),
      new TextField('longitude', 'Longitude', { inputMode: 'decimal' }),
    ];
  }

  encode({ latitude, longitude }) {
    const lat = Number(latitude);
    const lon = Number(longitude);
    const isValid = latitude && longitude && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    return isValid ? `geo:${lat},${lon}` : '';
  }
}

// ---------- Colors ----------

// Accepts "#abc" or "#aabbcc" (the "#" is optional), plus "#abcd" or "#aabbccdd" when allowAlpha.
// Returns lowercase "#aabbcc", or "#aabbccdd" when not fully opaque; null when invalid.
function normalizeHex(text, { allowAlpha = false } = {}) {
  const match = /^#?([\da-f]+)$/i.exec(text.trim());
  const lengths = allowAlpha ? [3, 4, 6, 8] : [3, 6];
  if (!match || !lengths.includes(match[1].length)) return null;
  const digits = match[1].length <= 4 ? [...match[1]].map((digit) => digit + digit).join('') : match[1];
  const hex = `#${digits.toLowerCase()}`;
  return hex.endsWith('ff') && hex.length === 9 ? hex.slice(0, 7) : hex;
}

// "#rrggbbaa" → { color: "#rrggbb", alpha: 0–1 }.
function splitAlpha(hex) {
  return { color: hex.slice(0, 7), alpha: hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1 };
}

function withAlpha(color, alpha) {
  const byte = Math.round(alpha * 255);
  return byte === 255 ? color : `${color}${byte.toString(16).padStart(2, '0')}`;
}

function hexToRgb(hex) {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

function rgbToHex(rgb) {
  const toByte = (channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, '0');
  return `#${rgb.map(toByte).join('')}`;
}

class HsvColor {
  constructor(hue, saturation, value) {
    this.hue = hue;
    this.saturation = saturation;
    this.value = value;
  }

  static fromHex(hex) {
    const [r, g, b] = hexToRgb(hex).map((channel) => channel / 255);
    const max = Math.max(r, g, b);
    const delta = max - Math.min(r, g, b);
    let sector = 0;
    if (delta && max === r) sector = ((g - b) / delta) % 6;
    else if (delta && max === g) sector = (b - r) / delta + 2;
    else if (delta) sector = (r - g) / delta + 4;
    return new HsvColor((sector * 60 + 360) % 360, max ? delta / max : 0, max);
  }

  toHex() {
    const channel = (n) => {
      const k = (n + this.hue / 60) % 6;
      return (this.value - this.value * this.saturation * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
    };
    return rgbToHex([channel(5), channel(3), channel(1)]);
  }
}

// 0–255 sRGB channel to 0–1 linear light, and back.
function srgbToLinear(channel) {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(linear) {
  const c = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

function getLinearLuminance([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function getRelativeLuminance(hexColor) {
  return getLinearLuminance(hexToRgb(hexColor).map(srgbToLinear));
}

// Above this luminance a background reads as light: black on it beats white on it.
const LIGHT_BACKGROUND_LUMINANCE = 0.179;

// Recolours pixels so each keeps at least `ratio` contrast with the background, keeping hue:
// on a light background, highlights are compressed towards dark; on a dark one, shadows towards light.
// tanh keeps tones well inside the limit nearly as they were and only squeezes those near or past it.
class ContrastAdjuster {
  constructor(backgroundColor, ratio) {
    const background = getRelativeLuminance(backgroundColor);
    this.darkens = background > LIGHT_BACKGROUND_LUMINANCE;
    this.limit = this.darkens
      ? Math.max(0, (background + 0.05) / ratio - 0.05)
      : Math.min(1, (background + 0.05) * ratio - 0.05);
  }

  // rgb: 0–255 channels; returns adjusted 0–255 channels.
  adjust(rgb) {
    const linear = rgb.map(srgbToLinear);
    const luminance = getLinearLuminance(linear);
    return (this.darkens ? this.darken(linear, luminance) : this.lighten(linear, luminance)).map(linearToSrgb);
  }

  darken(linear, luminance) {
    if (luminance === 0 || this.limit === 0) return linear.map(() => 0);
    const target = this.limit * Math.tanh(luminance / this.limit);
    return linear.map((channel) => channel * (target / luminance));
  }

  lighten(linear, luminance) {
    const headroom = 1 - this.limit;
    const distance = 1 - luminance;
    if (distance === 0 || headroom === 0) return linear.map(() => 1);
    const target = headroom * Math.tanh(distance / headroom);
    return linear.map((channel) => 1 - (1 - channel) * (target / distance));
  }
}

function getContrastRatio(firstColor, secondColor) {
  const [lighter, darker] = [getRelativeLuminance(firstColor), getRelativeLuminance(secondColor)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

function getReadableTextColor(backgroundColor) {
  return getContrastRatio(backgroundColor, '#000000') >= getContrastRatio(backgroundColor, '#ffffff') ? '#000000' : '#ffffff';
}

// Below this contrast ratio against the background, phone cameras start to miss modules.
const MIN_SCAN_CONTRAST = 3;

class ContrastGrade {
  constructor(minimumRatio, label, isWarning) {
    this.minimumRatio = minimumRatio;
    this.label = label;
    this.isWarning = isWarning;
  }

  static find(ratio) {
    return CONTRAST_GRADES.find((grade) => ratio >= grade.minimumRatio);
  }
}

// Highest first; the last grade catches everything.
const CONTRAST_GRADES = [
  new ContrastGrade(7, 'Great', false),
  new ContrastGrade(4.5, 'Good', false),
  new ContrastGrade(MIN_SCAN_CONTRAST, 'OK', false),
  new ContrastGrade(0, 'Poor: may not scan', true),
];

// Most common distinct colours in an image, skipping transparent and near-white pixels.
function extractPalette(source, maxColors = 4) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const buckets = new Map();
  for (let index = 0; index < data.length; index += 4) {
    const [r, g, b, alpha] = data.subarray(index, index + 4);
    if (alpha < 128 || Math.min(r, g, b) > 235) continue;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bucket = buckets.get(key) ?? { count: 0, sum: [0, 0, 0] };
    bucket.count++;
    bucket.sum[0] += r;
    bucket.sum[1] += g;
    bucket.sum[2] += b;
    buckets.set(key, bucket);
  }
  const ranked = [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .map((bucket) => bucket.sum.map((total) => total / bucket.count));
  const chosen = [];
  for (const rgb of ranked) {
    const isDistinct = chosen.every((other) => Math.hypot(...rgb.map((channel, i) => channel - other[i])) > 64);
    if (isDistinct) chosen.push(rgb);
    if (chosen.length === maxColors) break;
  }
  return chosen.map(rgbToHex);
}

function escapeXml(text) {
  return text.replace(/[&<>"]/g, (character) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[character]};`);
}

// ---------- Geometry ----------

const FINDER_SIZE = 7;
const SVG_FONT_FAMILY = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';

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

function uniformRadii(radius) {
  return [radius, radius, radius, radius];
}

function circlePath(centreX, centreY, radius, clockwise = true) {
  const n = formatNumber;
  const sweep = clockwise ? 1 : 0;
  return `M${n(centreX - radius)} ${n(centreY)}a${n(radius)} ${n(radius)} 0 1 ${sweep} ${n(radius * 2)} 0`
    + `a${n(radius)} ${n(radius)} 0 1 ${sweep} ${n(-radius * 2)} 0z`;
}

function diamondPath(centreX, centreY, radius) {
  const n = formatNumber;
  return `M${n(centreX)} ${n(centreY - radius)}L${n(centreX + radius)} ${n(centreY)}`
    + `L${n(centreX)} ${n(centreY + radius)}L${n(centreX - radius)} ${n(centreY)}z`;
}

class Rectangle {
  constructor(x, y, width, height) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }

  getCentre() {
    return [this.x + this.width / 2, this.y + this.height / 2];
  }
}

// Coordinates are in modules with (0, 0) at the first module; the quiet zone lies outside.
class QrMatrix {
  constructor(qr, isExcluded) {
    this.qr = qr;
    this.isExcluded = isExcluded;
    this.moduleCount = qr.getModuleCount();
  }

  isFinder(row, col) {
    const far = this.moduleCount - FINDER_SIZE;
    return (row < FINDER_SIZE && (col < FINDER_SIZE || col >= far)) || (row >= far && col < FINDER_SIZE);
  }

  // Dark modules outside the finder patterns and the logo; out-of-range counts as light.
  isDataDark(row, col) {
    const inside = row >= 0 && col >= 0 && row < this.moduleCount && col < this.moduleCount;
    return inside && this.qr.isDark(row, col) && !this.isFinder(row, col) && !this.isExcluded(row, col);
  }

  getFinderOrigins() {
    const far = this.moduleCount - FINDER_SIZE;
    return [[0, 0], [far, 0], [0, far]];
  }

  forEachDataModule(visit) {
    for (let row = 0; row < this.moduleCount; row++) {
      for (let col = 0; col < this.moduleCount; col++) {
        if (this.isDataDark(row, col)) visit(row, col);
      }
    }
  }

  // Calls visit(line, start, end) for each unbroken run of dark data modules along rows, or columns when vertical.
  forEachRun(vertical, visit) {
    const isDark = (line, index) => (vertical ? this.isDataDark(index, line) : this.isDataDark(line, index));
    for (let line = 0; line < this.moduleCount; line++) {
      let index = 0;
      while (index < this.moduleCount) {
        if (!isDark(line, index)) { index++; continue; }
        const start = index;
        while (index < this.moduleCount && isDark(line, index)) index++;
        visit(line, start, index);
      }
    }
  }
}

// ---------- Dot (module) shapes ----------

class BaseModuleShape {
  constructor(id, label, isRectilinear) {
    if (new.target === BaseModuleShape) throw new TypeError('BaseModuleShape is abstract');
    this.id = id;
    this.label = label;
    this.isRectilinear = isRectilinear;
  }

  buildPath(matrix) {
    throw new Error('buildPath() not implemented');
  }
}

// Draws each horizontal run of dark modules as one shape, which keeps the path short.
class BaseRunModuleShape extends BaseModuleShape {
  getCornerRadius() {
    throw new Error('getCornerRadius() not implemented');
  }

  buildPath(matrix) {
    const parts = [];
    matrix.forEachRun(false, (row, start, end) => parts.push(this.buildRunPath(matrix, row, start, end)));
    return parts.join('');
  }

  buildRunPath(matrix, row, start, end) {
    const radius = this.getCornerRadius();
    if (radius === 0) return rectPath(start, row, end - start, 1);
    // Only corners with no dark module above/below get rounded, so touching modules stay joined.
    const roundIfOpen = (neighbourRow, neighbourCol) => (matrix.isDataDark(neighbourRow, neighbourCol) ? 0 : radius);
    return roundedRectPath(start, row, end - start, 1, [
      roundIfOpen(row - 1, start),
      roundIfOpen(row - 1, end - 1),
      roundIfOpen(row + 1, end - 1),
      roundIfOpen(row + 1, start),
    ]);
  }
}

class SquareModuleShape extends BaseRunModuleShape {
  constructor() { super('square', 'Square', true); }

  getCornerRadius() { return 0; }
}

class RoundedModuleShape extends BaseRunModuleShape {
  constructor() { super('rounded', 'Rounded', false); }

  getCornerRadius() { return 0.5; }
}

// One square per module; a corner may be rounded only when both modules beside it are light.
class BaseCornerModuleShape extends BaseModuleShape {
  // cornerIndex: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left.
  getCornerRadius(cornerIndex) {
    throw new Error('getCornerRadius() not implemented');
  }

  buildPath(matrix) {
    const parts = [];
    matrix.forEachDataModule((row, col) => {
      const isOpen = (rowStep, colStep) => !matrix.isDataDark(row + rowStep, col) && !matrix.isDataDark(row, col + colStep);
      const radii = [[-1, -1], [-1, 1], [1, 1], [1, -1]]
        .map(([rowStep, colStep], cornerIndex) => (isOpen(rowStep, colStep) ? this.getCornerRadius(cornerIndex) : 0));
      parts.push(roundedRectPath(col, row, 1, 1, radii));
    });
    return parts.join('');
  }
}

class ClassyModuleShape extends BaseCornerModuleShape {
  constructor() { super('classy', 'Leaf', false); }

  getCornerRadius(cornerIndex) { return cornerIndex % 2 === 0 ? 0.5 : 0; }
}

// Each dark module drawn on its own, as a shape inside its 1×1 cell.
class BaseCellModuleShape extends BaseModuleShape {
  buildCellPath(x, y) {
    throw new Error('buildCellPath() not implemented');
  }

  buildPath(matrix) {
    const parts = [];
    matrix.forEachDataModule((row, col) => parts.push(this.buildCellPath(col, row)));
    return parts.join('');
  }
}

class DotModuleShape extends BaseCellModuleShape {
  constructor() { super('dots', 'Dots', false); }

  buildCellPath(x, y) { return circlePath(x + 0.5, y + 0.5, 0.45); }
}

class SmallSquareModuleShape extends BaseCellModuleShape {
  constructor() { super('small-squares', 'Small squares', true); }

  buildCellPath(x, y) { return rectPath(x + 0.12, y + 0.12, 0.76, 0.76); }
}

class DiamondModuleShape extends BaseCellModuleShape {
  constructor() { super('diamonds', 'Diamonds', false); }

  buildCellPath(x, y) { return diamondPath(x + 0.5, y + 0.5, 0.55); }
}

// Runs of modules drawn as pills, along columns or rows.
class BaseBarModuleShape extends BaseModuleShape {
  isVertical() {
    throw new Error('isVertical() not implemented');
  }

  buildPath(matrix) {
    const parts = [];
    const inset = 0.1;
    const radius = 0.5 - inset;
    matrix.forEachRun(this.isVertical(), (line, start, end) => {
      const length = end - start - inset * 2;
      parts.push(this.isVertical()
        ? roundedRectPath(line + inset, start + inset, 1 - inset * 2, length, uniformRadii(radius))
        : roundedRectPath(start + inset, line + inset, length, 1 - inset * 2, uniformRadii(radius)));
    });
    return parts.join('');
  }
}

class VerticalBarModuleShape extends BaseBarModuleShape {
  constructor() { super('vertical-bars', 'Vertical bars', false); }

  isVertical() { return true; }
}

class HorizontalBarModuleShape extends BaseBarModuleShape {
  constructor() { super('horizontal-bars', 'Horizontal bars', false); }

  isVertical() { return false; }
}

// ---------- Corner (finder) shapes ----------

class BaseFinderPartShape {
  constructor(id, label, isRectilinear) {
    if (new.target === BaseFinderPartShape) throw new TypeError('BaseFinderPartShape is abstract');
    this.id = id;
    this.label = label;
    this.isRectilinear = isRectilinear;
  }

  // Shown as a warning when this shape is known to trip up some scanners.
  getScanWarning() {
    return '';
  }

  // (x, y) is the top-left of a 7×7 finder pattern.
  buildPartPath(x, y) {
    throw new Error('buildPartPath() not implemented');
  }

  buildPath(matrix) {
    return matrix.getFinderOrigins().map(([x, y]) => this.buildPartPath(x, y)).join('');
  }
}

// The 7×7 ring: an outer shape with a 5×5 hole wound the other way.
class SquareCornerFrameShape extends BaseFinderPartShape {
  constructor() { super('square', 'Square', true); }

  buildPartPath(x, y) { return rectPath(x, y, 7, 7) + rectPath(x + 1, y + 1, 5, 5, false); }
}

class RoundedCornerFrameShape extends BaseFinderPartShape {
  constructor() { super('rounded', 'Rounded', false); }

  buildPartPath(x, y) {
    return roundedRectPath(x, y, 7, 7, uniformRadii(2)) + roundedRectPath(x + 1, y + 1, 5, 5, uniformRadii(1.2), false);
  }
}

class CircleCornerFrameShape extends BaseFinderPartShape {
  constructor() { super('circle', 'Circle', false); }

  buildPartPath(x, y) { return circlePath(x + 3.5, y + 3.5, 3.5) + circlePath(x + 3.5, y + 3.5, 2.5, false); }

  // Scanners find codes by the 1:1:3:1:1 stripes across each corner; a ring only has them through its centre.
  getScanWarning() {
    return 'Circle corner frames scan less reliably in some apps.';
  }
}

class LeafCornerFrameShape extends BaseFinderPartShape {
  constructor() { super('leaf', 'Leaf', false); }

  buildPartPath(x, y) {
    return roundedRectPath(x, y, 7, 7, [3, 0, 3, 0]) + roundedRectPath(x + 1, y + 1, 5, 5, [2, 0, 2, 0], false);
  }
}

// The 3×3 centre, two modules in from the pattern's corner.
class BaseCornerCenterShape extends BaseFinderPartShape {
  buildCenterPath(x, y) {
    throw new Error('buildCenterPath() not implemented');
  }

  buildPartPath(x, y) { return this.buildCenterPath(x + 2, y + 2); }
}

class SquareCornerCenterShape extends BaseCornerCenterShape {
  constructor() { super('square', 'Square', true); }

  buildCenterPath(x, y) { return rectPath(x, y, 3, 3); }
}

class RoundedCornerCenterShape extends BaseCornerCenterShape {
  constructor() { super('rounded', 'Rounded', false); }

  buildCenterPath(x, y) { return roundedRectPath(x, y, 3, 3, uniformRadii(0.9)); }
}

class CircleCornerCenterShape extends BaseCornerCenterShape {
  constructor() { super('circle', 'Circle', false); }

  buildCenterPath(x, y) { return circlePath(x + 1.5, y + 1.5, 1.5); }
}

class LeafCornerCenterShape extends BaseCornerCenterShape {
  constructor() { super('leaf', 'Leaf', false); }

  buildCenterPath(x, y) { return roundedRectPath(x, y, 3, 3, [1.3, 0, 1.3, 0]); }
}

class DiamondCornerCenterShape extends BaseCornerCenterShape {
  constructor() { super('diamond', 'Diamond', false); }

  buildCenterPath(x, y) { return diamondPath(x + 1.5, y + 1.5, 1.7); }
}

// ---------- Fills ----------

class BaseFill {
  constructor(id, label) {
    if (new.target === BaseFill) throw new TypeError('BaseFill is abstract');
    this.id = id;
    this.label = label;
  }

  get hasEndColor() { return false; }

  get hasAngle() { return false; }

  getColors(paint) {
    throw new Error('getColors() not implemented');
  }

  // The contrast the scan warning and readout judge this fill by.
  getContrast(paint, background) {
    return Math.min(...this.getColors(paint).map((color) => getContrastRatio(color, background)));
  }

  getLowContrastWarning() {
    return 'Low contrast: this may not scan reliably.';
  }

  // A scan problem particular to this fill, beyond contrast; empty when there is none.
  getScanWarning(paint) {
    return '';
  }

  // Like getScanWarning, for the corner squares, which scanners use to find the code.
  getCornerScanWarning(paint) {
    return '';
  }

  // Shown when nothing more specific is wrong, for fills whose scannability the checks can't vouch for.
  getTestReminder() {
    return '';
  }

  // Returns { defs, paint }: markup for <defs> and the value for a fill attribute.
  // preview: true for the live page, where images may use short-lived blob URLs.
  createSvgPaint(id, box, paint, preview) {
    throw new Error('createSvgPaint() not implemented');
  }

  createCanvasPaint(context, box, paint) {
    throw new Error('createCanvasPaint() not implemented');
  }
}

class SolidFill extends BaseFill {
  constructor() { super('solid', 'Solid'); }

  getColors(paint) { return [paint.startColor]; }

  createSvgPaint(id, box, paint) { return { defs: '', paint: paint.startColor }; }

  createCanvasPaint(context, box, paint) { return paint.startColor; }
}

class BaseGradientFill extends BaseFill {
  get hasEndColor() { return true; }

  getColors(paint) { return [paint.startColor, paint.endColor]; }

  // Returns the opening tag of the SVG gradient element; stops are added by the base.
  createSvgGradientTag(id, box, paint) {
    throw new Error('createSvgGradientTag() not implemented');
  }

  createCanvasGradient(context, box, paint) {
    throw new Error('createCanvasGradient() not implemented');
  }

  getSvgTagName() {
    throw new Error('getSvgTagName() not implemented');
  }

  createSvgPaint(id, box, paint) {
    const stops = `<stop offset="0" stop-color="${paint.startColor}"/><stop offset="1" stop-color="${paint.endColor}"/>`;
    return {
      defs: `${this.createSvgGradientTag(id, box, paint)}${stops}</${this.getSvgTagName()}>`,
      paint: `url(#${id})`,
    };
  }

  createCanvasPaint(context, box, paint) {
    const gradient = this.createCanvasGradient(context, box, paint);
    gradient.addColorStop(0, paint.startColor);
    gradient.addColorStop(1, paint.endColor);
    return gradient;
  }
}

class LinearGradientFill extends BaseGradientFill {
  constructor() { super('linear', 'Linear gradient'); }

  get hasAngle() { return true; }

  getSvgTagName() { return 'linearGradient'; }

  // The gradient line through the box centre at the paint's angle, long enough to span the box.
  computeLine(box, paint) {
    const radians = (paint.angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(radians), Math.sin(radians)];
    const halfLength = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2;
    const [centreX, centreY] = box.getCentre();
    return [centreX - dx * halfLength, centreY - dy * halfLength, centreX + dx * halfLength, centreY + dy * halfLength];
  }

  createSvgGradientTag(id, box, paint) {
    const [x1, y1, x2, y2] = this.computeLine(box, paint).map(formatNumber);
    return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">`;
  }

  createCanvasGradient(context, box, paint) {
    return context.createLinearGradient(...this.computeLine(box, paint));
  }
}

class RadialGradientFill extends BaseGradientFill {
  constructor() { super('radial', 'Radial gradient'); }

  getSvgTagName() { return 'radialGradient'; }

  computeRadius(box) {
    return Math.hypot(box.width, box.height) / 2;
  }

  createSvgGradientTag(id, box) {
    const [centreX, centreY] = box.getCentre().map(formatNumber);
    return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${centreX}" cy="${centreY}" r="${formatNumber(this.computeRadius(box))}">`;
  }

  createCanvasGradient(context, box) {
    const [centreX, centreY] = box.getCentre();
    return context.createRadialGradient(centreX, centreY, 0, centreX, centreY, this.computeRadius(box));
  }
}

// The logo stretched (cropped to cover) across the code, seen only through the dark modules,
// recoloured just enough to scan. Its see-through parts show the paint's start colour (the backdrop).
class ImageFill extends BaseFill {
  constructor(id = 'image', label = 'Image') { super(id, label); }

  // Every sampled pixel, as drawn.
  getColors(paint) { return paint.image.sampleColors(paint.startColor); }

  // A code survives a share of bad modules, so judge the image by its weaker pixels, not its very worst.
  getContrast(paint, background) {
    const ratios = paint.image.sampleColors(paint.startColor)
      .map((color) => getContrastRatio(color, background))
      .sort((a, b) => a - b);
    // An image with nothing opaque draws nothing to scan.
    return ratios[Math.floor(ratios.length * IMAGE_CONTRAST_PERCENTILE)] ?? 1;
  }

  getLowContrastWarning() {
    return 'Parts of the image are close to the background color, so it may not scan. Higher error correction helps.';
  }

  // The checks sample the image coarsely; fine detail and busy images can still defeat a phone camera.
  getTestReminder() {
    return 'Codes made from an image may not scan well. Test it with a few phones before using it.';
  }

  createSvgPaint(id, box, paint) {
    const n = formatNumber;
    const size = `width="${n(box.width)}" height="${n(box.height)}"`;
    return {
      defs: `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${n(box.x)}" y="${n(box.y)}" ${size}>`
        + `<image href="${paint.image.getDataUrl(paint.startColor)}" ${size} preserveAspectRatio="none"/></pattern>`,
      paint: `url(#${id})`,
    };
  }

  createCanvasPaint(context, box, paint) {
    const source = paint.image.getCanvas(paint.startColor);
    const pattern = context.createPattern(source, 'no-repeat');
    pattern.setTransform(new DOMMatrix().translate(box.x, box.y).scale(box.width / source.width, box.height / source.height));
    return pattern;
  }
}

// One small copy of the image per dark module, so the image itself is the dot.
// Its see-through parts show the background, so a silhouette keeps its outline.
class StampFill extends ImageFill {
  constructor() { super('stamp', 'Stamp'); }

  createSvgPaint(id, box, paint) {
    return {
      defs: `<pattern id="${id}" patternUnits="userSpaceOnUse" width="1" height="1">`
        + `<image href="${paint.image.getDataUrl(paint.startColor)}" width="1" height="1" preserveAspectRatio="none"/></pattern>`,
      paint: `url(#${id})`,
    };
  }

  // Module coordinates put each module on a whole unit, so a one-unit tile lands one stamp per module.
  createCanvasPaint(context, box, paint) {
    const source = paint.image.getCanvas(paint.startColor);
    const pattern = context.createPattern(source, 'repeat');
    pattern.setTransform(new DOMMatrix().scale(1 / source.width, 1 / source.height));
    return pattern;
  }

  getScanWarning(paint) {
    const coverage = paint.image.getCoverage();
    if (coverage >= MIN_STAMP_COVERAGE) return '';
    return `The image fills only ${Math.round(coverage * 100)}% of each dot, so the code may not scan. Bold shapes that fill their square work best.`;
  }

  getCornerScanWarning(paint) {
    if (paint.image.getCoverage() >= MIN_STAMP_CORNER_COVERAGE) return '';
    return "The corner squares are made of see-through stamps, so scanners may not find the code. Images that fill their whole square work best.";
  }
}

// Scanners judge a module by how dark it looks; with much less ink than this it can read as light.
// A heart covering 39% still decoded in testing; a small dot covering under 1% did not.
const MIN_STAMP_COVERAGE = 0.35;
// Corners need nearly solid stamps: in testing, a heart, a circle logo and a wide logo all failed there,
// while a full-square image scanned.
const MIN_STAMP_CORNER_COVERAGE = 0.9;
const STAMP_FILL = new StampFill();

// Share of the image's pixels allowed to fall below the scan contrast before warning.
const IMAGE_CONTRAST_PERCENTILE = 0.05;
// Above MIN_SCAN_CONTRAST, leaving headroom for print, glare and cheap cameras.
const IMAGE_FILL_CONTRAST = 4.5;
const IMAGE_FILL = new ImageFill();

class Paint {
  // image: a ContrastAdjustedImage, used by image fills; startColor may be null for them (see-through stays see-through).
  constructor(fill, startColor, endColor = startColor, angle = 0, image = null) {
    this.fill = fill;
    this.startColor = startColor;
    this.endColor = endColor;
    this.angle = angle;
    this.image = image;
  }

  getColors() { return this.fill.getColors(this); }

  getContrast(background) { return this.fill.getContrast(this, background); }

  getLowContrastWarning() { return this.fill.getLowContrastWarning(); }

  getScanWarning() { return this.fill.getScanWarning(this); }

  getCornerScanWarning() { return this.fill.getCornerScanWarning(this); }

  getTestReminder() { return this.fill.getTestReminder(); }

  createSvgPaint(id, box, preview) { return this.fill.createSvgPaint(id, box, this, preview); }

  createCanvasPaint(context, box) { return this.fill.createCanvasPaint(context, box, this); }
}

// ---------- Logo ----------

// A logo hides the centre modules, so it needs the highest error correction to stay scannable.
const LOGO_ERROR_CORRECTION = 'H';
// Uploads are downscaled once so exports stay small and redraws stay fast.
const LOGO_MAX_PIXELS = 512;
const LOGO_SAMPLE_PIXELS = 24;
// Alpha below this counts as see-through; anti-aliased edges of opaque images stay above it.
const OPAQUE_ALPHA = 250;
// How far the suggested background moves from the image's average colour towards white.
const SUGGESTED_BACKGROUND_TINT = 0.88;
// Recoloured images are cached per colour pair; a colour-picker drag would otherwise grow this without bound.
const ADJUSTED_IMAGE_CACHE_SIZE = 6;

// How an image is scaled into a square box, centred.
class BaseImageFit {
  constructor(id) {
    if (new.target === BaseImageFit) throw new TypeError('BaseImageFit is abstract');
    this.id = id;
  }

  // Given the scales that fit each side exactly, the one to use.
  chooseScale(widthScale, heightScale) {
    throw new Error('chooseScale() not implemented');
  }

  computeRect(imageWidth, imageHeight, box) {
    const scale = this.chooseScale(box.width / imageWidth, box.height / imageHeight);
    const width = imageWidth * scale;
    const height = imageHeight * scale;
    return new Rectangle(box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height);
  }
}

// Fills the box, cropping the overflow.
class CoverImageFit extends BaseImageFit {
  constructor() { super('cover'); }

  chooseScale(widthScale, heightScale) { return Math.max(widthScale, heightScale); }
}

// Shows the whole image, leaving the rest of the box clear.
class ContainImageFit extends BaseImageFit {
  constructor() { super('contain'); }

  chooseScale(widthScale, heightScale) { return Math.min(widthScale, heightScale); }
}

const COVER_FIT = new CoverImageFit();
const CONTAIN_FIT = new ContainImageFit();
const LOGO_PLATE_FALLBACK_COLOR = '#ffffff';

class LogoOverlay {
  constructor(dataUrl, previewUrl, image, palette) {
    this.dataUrl = dataUrl;
    this.previewUrl = previewUrl;
    this.image = image;
    this.palette = palette;
    this.adjustedRenders = new Map();
    this.samples = new Map();
    this.sample = this.getSample(COVER_FIT);
    this.hasTransparency = this.sample.some((value, index) => index % 4 === 3 && value < OPAQUE_ALPHA);
  }

  getHref(preview) {
    return preview ? this.previewUrl : this.dataUrl;
  }

  // A square canvas with the image placed by `fit`, over `underColor` (null leaves it transparent).
  drawFitted(size, underColor, fit) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (underColor) {
      context.fillStyle = underColor;
      context.fillRect(0, 0, size, size);
    }
    const rect = fit.computeRect(this.image.naturalWidth, this.image.naturalHeight, new Rectangle(0, 0, size, size));
    context.drawImage(this.image, rect.x, rect.y, rect.width, rect.height);
    return canvas;
  }

  // A small RGBA sample of the image as `fit` places it, for judging colours and coverage cheaply.
  getSample(fit) {
    if (!this.samples.has(fit)) {
      const context = this.drawFitted(LOGO_SAMPLE_PIXELS, null, fit).getContext('2d');
      this.samples.set(fit, context.getImageData(0, 0, LOGO_SAMPLE_PIXELS, LOGO_SAMPLE_PIXELS).data);
    }
    return this.samples.get(fit);
  }

  // How much of the square `fit` leaves the image covering, 0–1, counting partial transparency.
  getCoverage(fit) {
    const sample = this.getSample(fit);
    let total = 0;
    for (let index = 3; index < sample.length; index += 4) total += sample[index] / 255;
    return total / (sample.length / 4);
  }

  // A light tint of the image's average colour: dark-on-light codes scan everywhere.
  suggestBackground() {
    const total = [0, 0, 0];
    let weight = 0;
    for (let index = 0; index < this.sample.length; index += 4) {
      const alpha = this.sample[index + 3] / 255;
      for (let channel = 0; channel < 3; channel++) total[channel] += this.sample[index + channel] * alpha;
      weight += alpha;
    }
    const average = weight ? total.map((sum) => sum / weight) : [255, 255, 255];
    return rgbToHex(average.map((channel) => channel * (1 - SUGGESTED_BACKGROUND_TINT) + 255 * SUGGESTED_BACKGROUND_TINT));
  }

  // The sampled pixels as they appear in the code: composited over `underColor`,
  // or with null, only the opaque pixels (the see-through ones show the background instead).
  sampleColors(underColor, fit = COVER_FIT) {
    const sample = this.getSample(fit);
    const under = underColor && hexToRgb(underColor);
    const colors = [];
    for (let index = 0; index < sample.length; index += 4) {
      const alpha = sample[index + 3] / 255;
      if (!under && sample[index + 3] < OPAQUE_ALPHA) continue;
      const blend = (channel) => (under ? sample[index + channel] * alpha + under[channel] * (1 - alpha) : sample[index + channel]);
      colors.push(rgbToHex([0, 1, 2].map(blend)));
    }
    return colors;
  }

  static async loadFile(file) {
    const sourceUrl = URL.createObjectURL(file);
    const source = await LogoOverlay.loadImage(sourceUrl).finally(() => URL.revokeObjectURL(sourceUrl));
    const scale = Math.min(1, LOGO_MAX_PIXELS / Math.max(source.naturalWidth, source.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    // Exports embed the data URL (blob URLs die outside this page); the live preview
    // uses a blob URL so each redraw doesn't re-parse a large attribute.
    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const image = await LogoOverlay.loadImage(dataUrl);
    // Only colours dark enough to scan as dots on white are worth offering.
    const palette = extractPalette(canvas).filter((color) => getContrastRatio(color, '#ffffff') >= MIN_SCAN_CONTRAST);
    return new LogoOverlay(dataUrl, URL.createObjectURL(blob), image, palette);
  }

  static loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Not a readable image'));
      image.src = url;
    });
  }

  release() {
    URL.revokeObjectURL(this.previewUrl);
  }
}

// The logo as drawn in the dots: placed by `fit`, over the dot colour, darkened by choice (0–1),
// then recoloured against one background.
class ContrastAdjustedImage {
  constructor(logo, backgroundColor, darkness, fit = COVER_FIT) {
    this.logo = logo;
    this.backgroundColor = backgroundColor;
    this.fit = fit;
    this.brightness = 1 - darkness;
    this.adjuster = new ContrastAdjuster(backgroundColor, IMAGE_FILL_CONTRAST);
  }

  getCanvas(underColor) {
    return this.getRender(underColor).canvas;
  }

  getDataUrl(underColor) {
    const render = this.getRender(underColor);
    render.dataUrl ??= render.canvas.toDataURL('image/png');
    return render.dataUrl;
  }

  getRender(underColor) {
    const cache = this.logo.adjustedRenders;
    const key = `${underColor}|${this.backgroundColor}|${this.brightness}|${this.fit.id}`;
    if (!cache.has(key)) {
      if (cache.size >= ADJUSTED_IMAGE_CACHE_SIZE) cache.delete(cache.keys().next().value);
      cache.set(key, { canvas: this.createCanvas(underColor), dataUrl: null });
    }
    return cache.get(key);
  }

  createCanvas(underColor) {
    const canvas = this.logo.drawFitted(LOGO_MAX_PIXELS, underColor, this.fit);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = pixels;
    for (let index = 0; index < data.length; index += 4) {
      const [r, g, b] = this.recolor([data[index], data[index + 1], data[index + 2]]);
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
    }
    context.putImageData(pixels, 0, 0);
    return canvas;
  }

  sampleColors(underColor) {
    return this.logo.sampleColors(underColor, this.fit).map((color) => rgbToHex(this.recolor(hexToRgb(color))));
  }

  getCoverage() {
    return this.logo.getCoverage(this.fit);
  }

  // Darkening scales light, not sRGB values, so mid-tones and shadows fade evenly.
  recolor(rgb) {
    const darkened = rgb.map((channel) => linearToSrgb(srgbToLinear(channel) * this.brightness));
    return this.adjuster.adjust(darkened);
  }
}

class BaseLogoBacking {
  constructor(id, label) {
    if (new.target === BaseLogoBacking) throw new TypeError('BaseLogoBacking is abstract');
    this.id = id;
    this.label = label;
  }

  computePlate(image, padding) {
    throw new Error('computePlate() not implemented');
  }

  // Whether the module at (row, col) is hidden to make room for the logo.
  excludes(row, col, plate) {
    throw new Error('excludes() not implemented');
  }

  // '' draws no plate.
  buildPlatePath(plate) {
    throw new Error('buildPlatePath() not implemented');
  }
}

// Snapped outward to whole modules so no module is left partly covered.
class BaseRectLogoBacking extends BaseLogoBacking {
  getCornerRadius() {
    throw new Error('getCornerRadius() not implemented');
  }

  computePlate(image, padding) {
    const left = Math.floor(image.x - padding);
    const top = Math.floor(image.y - padding);
    const right = Math.ceil(image.x + image.width + padding);
    const bottom = Math.ceil(image.y + image.height + padding);
    return new Rectangle(left, top, right - left, bottom - top);
  }

  excludes(row, col, plate) {
    return col >= plate.x && col < plate.x + plate.width && row >= plate.y && row < plate.y + plate.height;
  }

  buildPlatePath(plate) {
    return roundedRectPath(plate.x, plate.y, plate.width, plate.height, uniformRadii(this.getCornerRadius()));
  }
}

class SquareLogoBacking extends BaseRectLogoBacking {
  constructor() { super('square', 'Square'); }

  getCornerRadius() { return 0; }
}

class CircleLogoBacking extends BaseLogoBacking {
  constructor() { super('circle', 'Circle'); }

  computePlate(image, padding) {
    const [centreX, centreY] = image.getCentre();
    const radius = Math.hypot(image.width, image.height) / 2 + padding;
    return new Rectangle(centreX - radius, centreY - radius, radius * 2, radius * 2);
  }

  // Hides every module the circle touches, so none is drawn half under the plate.
  excludes(row, col, plate) {
    const [centreX, centreY] = plate.getCentre();
    const nearestX = Math.min(Math.max(centreX, col), col + 1);
    const nearestY = Math.min(Math.max(centreY, row), row + 1);
    return Math.hypot(nearestX - centreX, nearestY - centreY) < plate.width / 2;
  }

  buildPlatePath(plate) {
    const [centreX, centreY] = plate.getCentre();
    return circlePath(centreX, centreY, plate.width / 2);
  }
}

// For logos with their own background: drawn straight over the modules.
class NoLogoBacking extends BaseLogoBacking {
  constructor() { super('none', 'None'); }

  computePlate(image) { return image; }

  excludes() { return false; }

  buildPlatePath() { return ''; }
}

class LogoPlacement {
  constructor(logo, moduleCount, style) {
    this.logo = logo;
    this.backing = style.logoBacking;
    this.platePaint = style.background.isVisible ? style.background : new BackgroundPaint(LOGO_PLATE_FALLBACK_COLOR);
    const span = (moduleCount * style.logoSize) / 100;
    const aspect = logo.image.naturalWidth / logo.image.naturalHeight;
    const width = aspect >= 1 ? span : span * aspect;
    const height = aspect >= 1 ? span / aspect : span;
    this.image = new Rectangle((moduleCount - width) / 2, (moduleCount - height) / 2, width, height);
    this.plate = this.backing.computePlate(this.image, style.logoPadding);
    this.platePath = this.backing.buildPlatePath(this.plate);
  }

  excludes(row, col) {
    return this.backing.excludes(row, col, this.plate);
  }

  createSvgMarkup(preview) {
    const { image } = this;
    const n = formatNumber;
    const plate = this.platePath ? this.platePaint.createSvgPath(this.platePath) : '';
    return `${plate}<image href="${this.logo.getHref(preview)}" x="${n(image.x)}" y="${n(image.y)}" width="${n(image.width)}" height="${n(image.height)}"/>`;
  }

  draw(context) {
    const { image } = this;
    if (this.platePath) this.platePaint.fill(context, this.platePath);
    context.drawImage(this.logo.image, image.x, image.y, image.width, image.height);
  }
}

// What an uploaded image is used for.
class BaseLogoUse {
  constructor(id, label) {
    if (new.target === BaseLogoUse) throw new TypeError('BaseLogoUse is abstract');
    this.id = id;
    this.label = label;
  }

  // Whether the image is drawn in the middle of the code, which hides modules there.
  get placesImage() {
    throw new Error('placesImage not implemented');
  }

  // Whether the image replaces the dot colour, making the dot colour settings moot.
  get paintsDots() {
    throw new Error('paintsDots not implemented');
  }

  // Whether the image is recoloured to scan, which the darken slider adjusts.
  get recolorsImage() {
    return false;
  }

  // Whether the dot colour shows through the image's see-through parts, keeping the dot colour setting useful.
  get showsDotColorThroughImage() {
    return false;
  }

  // Whether the image decides the dot and corner shapes, making the shape settings moot.
  get replacesShapes() {
    return false;
  }

  // chosen: { dot, cornerFrame, cornerCenter } from the Shapes tab; returns the same keys.
  createShapes(chosen) {
    return chosen;
  }

  // backgroundColor: the opaque colour the code appears on (see-through parts judged on white);
  // backdropColor: shows through the image's own see-through parts; darkness: 0–1.
  createDotPaint(paint, logo, { backgroundColor, backdropColor, darkness }) {
    throw new Error('createDotPaint() not implemented');
  }

  // Settings to apply when an image is uploaded under this use.
  createStyleChanges(logo) {
    return {};
  }
}

class CenterLogoUse extends BaseLogoUse {
  constructor() { super('center', 'In the middle'); }

  get placesImage() { return true; }

  get paintsDots() { return false; }

  createDotPaint(paint) { return paint; }
}

class FillLogoUse extends BaseLogoUse {
  constructor() { super('fill', 'Inside the dots'); }

  get placesImage() { return false; }

  get paintsDots() { return true; }

  get recolorsImage() { return true; }

  get showsDotColorThroughImage() { return true; }

  createDotPaint(paint, logo, { backgroundColor, backdropColor, darkness }) {
    return new Paint(IMAGE_FILL, backdropColor, backdropColor, 0, new ContrastAdjustedImage(logo, backgroundColor, darkness));
  }

  createStyleChanges(logo) {
    return { background: logo.suggestBackground() };
  }
}

// Each dark module, corners included, is a small copy of the image.
class StampLogoUse extends BaseLogoUse {
  constructor() { super('stamp', 'As the dots'); }

  get placesImage() { return false; }

  get paintsDots() { return true; }

  get recolorsImage() { return true; }

  get replacesShapes() { return true; }

  // Whole squares on the module grid, so every module, corners included, gets one full stamp.
  createShapes() {
    return STAMP_SHAPES;
  }

  createDotPaint(paint, logo, { backgroundColor, darkness }) {
    return new Paint(STAMP_FILL, null, null, 0, new ContrastAdjustedImage(logo, backgroundColor, darkness, CONTAIN_FIT));
  }
}

const STAMP_SHAPES = {
  dot: new SquareModuleShape(),
  cornerFrame: new SquareCornerFrameShape(),
  cornerCenter: new SquareCornerCenterShape(),
};

function isLogoUsedFor(settings, property) {
  return settings.hasLogo && settings.getSelected('logoUse')[property];
}

function isImageInDots(settings) {
  return isLogoUsedFor(settings, 'paintsDots');
}

// Whether anything is drawn in the dot colour: not while the image paints the dots,
// unless the colour shows through see-through parts of the image.
function isDotColorUsed(settings) {
  return !isImageInDots(settings)
    || (settings.getSelected('logoUse').showsDotColorThroughImage && settings.logo.hasTransparency);
}

// ---------- Frames ----------

class FrameLayout {
  constructor(width, height, qrX, qrY) {
    this.width = width;
    this.height = height;
    this.qrX = qrX;
    this.qrY = qrY;
  }
}

// The QR area's background shape: a square, optionally with rounded corners.
function buildBackgroundPath(x, y, size, radius, clockwise = true) {
  return roundedRectPath(x, y, size, size, uniformRadii(radius), clockwise);
}

class BaseFrame {
  constructor(id, label) {
    if (new.target === BaseFrame) throw new TypeError('BaseFrame is abstract');
    this.id = id;
    this.label = label;
  }

  get isVisible() { return true; }

  get hasLabel() { return false; }

  computeLayout(qrSize) {
    throw new Error('computeLayout() not implemented');
  }

  createSvgMarkup(symbol) {
    throw new Error('createSvgMarkup() not implemented');
  }

  draw(context, symbol) {
    throw new Error('draw() not implemented');
  }
}

class NoFrame extends BaseFrame {
  constructor() { super('none', 'None'); }

  get isVisible() { return false; }

  computeLayout(qrSize) { return new FrameLayout(qrSize, qrSize, 0, 0); }

  createSvgMarkup() { return ''; }

  draw() {}
}

const FRAME_LABEL_FALLBACK = 'SCAN ME';

// A coloured border around the code, with an optional label band; sizes scale with the code.
class BaseRingFrame extends BaseFrame {
  getBandHeight(qrSize) { return 0; }

  isBandOnTop() { return false; }

  getThickness(qrSize) { return qrSize * 0.04; }

  computeLayout(qrSize) {
    const thickness = this.getThickness(qrSize);
    const band = this.getBandHeight(qrSize);
    const qrY = thickness + (this.isBandOnTop() ? band : 0);
    return new FrameLayout(qrSize + thickness * 2, qrSize + thickness * 2 + band, thickness, qrY);
  }

  buildRingPath(symbol) {
    const { layout, qrSize, backgroundRadius } = symbol;
    const outerRadius = this.getThickness(qrSize) + backgroundRadius;
    return roundedRectPath(0, 0, layout.width, layout.height, uniformRadii(outerRadius))
      + buildBackgroundPath(layout.qrX, layout.qrY, qrSize, backgroundRadius, false);
  }

  // Returns null when the frame has no label band.
  computeLabel(symbol) {
    const band = this.getBandHeight(symbol.qrSize);
    if (!band) return null;
    const { layout, qrSize, style } = symbol;
    const text = style.frameLabel || FRAME_LABEL_FALLBACK;
    const thickness = this.getThickness(qrSize);
    const bandTop = this.isBandOnTop() ? thickness / 2 : layout.qrY + qrSize;
    // Bold system fonts average ~0.62em per character; shrink long labels to fit.
    const fontSize = Math.min(band * 0.55, (layout.width * 0.88) / (Math.max(text.length, 1) * 0.62));
    return { text, x: layout.width / 2, y: bandTop + band / 2, fontSize, color: getReadableTextColor(style.frameColor) };
  }

  createSvgMarkup(symbol) {
    const ring = `<path fill="${symbol.style.frameColor}" d="${this.buildRingPath(symbol)}"/>`;
    const label = this.computeLabel(symbol);
    if (!label) return ring;
    const n = formatNumber;
    return `${ring}<text x="${n(label.x)}" y="${n(label.y)}" fill="${label.color}" font-family="${SVG_FONT_FAMILY}" `
      + `font-weight="700" font-size="${n(label.fontSize)}" text-anchor="middle" dominant-baseline="central">${escapeXml(label.text)}</text>`;
  }

  draw(context, symbol) {
    context.fillStyle = symbol.style.frameColor;
    context.fill(new Path2D(this.buildRingPath(symbol)));
    const label = this.computeLabel(symbol);
    if (!label) return;
    context.fillStyle = label.color;
    context.font = `700 ${label.fontSize}px ${SVG_FONT_FAMILY}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(label.text, label.x, label.y);
  }
}

class BorderFrame extends BaseRingFrame {
  constructor() { super('border', 'Border'); }
}

class BaseLabelFrame extends BaseRingFrame {
  get hasLabel() { return true; }

  getBandHeight(qrSize) { return qrSize * 0.2; }
}

class LabelBelowFrame extends BaseLabelFrame {
  constructor() { super('label-below', 'Label below'); }
}

class LabelAboveFrame extends BaseLabelFrame {
  constructor() { super('label-above', 'Label above'); }

  isBandOnTop() { return true; }
}

// ---------- Style ----------

// A rounded background never cuts into the finder patterns: the corner arc dips
// radius × (1 − 1/√2) ≈ 0.29 × radius in from the corner along the diagonal.
const MAX_BACKGROUND_RADIUS_PER_MARGIN = 3.4;

// The code's background: one colour with an opacity (0 is fully transparent).
class BackgroundPaint {
  constructor(hex) {
    const { color, alpha } = splitAlpha(hex);
    this.color = color;
    this.alpha = alpha;
  }

  get isVisible() { return this.alpha > 0; }

  get isOpaque() { return this.alpha === 1; }

  // What a scanner sees when see-through parts sit on white paper or a white screen.
  getEffectiveColor() {
    const white = 255 * (1 - this.alpha);
    return rgbToHex(hexToRgb(this.color).map((channel) => channel * this.alpha + white));
  }

  createSvgPath(path) {
    const opacity = this.isOpaque ? '' : ` fill-opacity="${formatNumber(this.alpha)}"`;
    return `<path fill="${this.color}"${opacity} d="${path}"/>`;
  }

  fill(context, path) {
    context.save();
    context.globalAlpha = this.alpha;
    context.fillStyle = this.color;
    context.fill(new Path2D(path));
    context.restore();
  }
}

class QrStyle {
  constructor({
    dotPaint, cornerFramePaint, cornerCenterPaint, background,
    dotShape, cornerFrameShape, cornerCenterShape, margin, roundness,
    frame, frameLabel, frameColor, logoSize, logoPadding, logoBacking,
  }) {
    this.dotPaint = dotPaint;
    this.cornerFramePaint = cornerFramePaint;
    this.cornerCenterPaint = cornerCenterPaint;
    this.background = background;
    this.dotShape = dotShape;
    this.cornerFrameShape = cornerFrameShape;
    this.cornerCenterShape = cornerCenterShape;
    this.margin = margin;
    this.roundness = roundness;
    this.frame = frame;
    this.frameLabel = frameLabel;
    this.frameColor = frameColor;
    this.logoSize = logoSize;
    this.logoPadding = logoPadding;
    this.logoBacking = logoBacking;
  }

  // Square-only codes stay pixel-sharp; curves need anti-aliasing.
  getShapeRendering() {
    const shapes = [this.dotShape, this.cornerFrameShape, this.cornerCenterShape];
    return shapes.every((shape) => shape.isRectilinear) ? 'crispEdges' : 'auto';
  }

  getBackgroundRadius(qrSize) {
    return (this.roundness / 100) * Math.min(qrSize / 2, this.margin * MAX_BACKGROUND_RADIUS_PER_MARGIN);
  }

  getForegroundColors() {
    const colors = this.getPaints().flatMap((paint) => paint.getColors());
    return [...new Set(colors)];
  }

  // A see-through code is judged as if placed on white.
  getEffectiveBackground() {
    return this.background.getEffectiveColor();
  }

  getPaints() {
    return [this.dotPaint, this.cornerFramePaint, this.cornerCenterPaint];
  }

  getMinContrast() {
    const background = this.getEffectiveBackground();
    return Math.min(...this.getPaints().map((paint) => paint.getContrast(background)));
  }

  findScanWarning() {
    const background = this.getEffectiveBackground();
    const backgroundLuminance = getRelativeLuminance(background);
    if (this.getForegroundColors().some((color) => getRelativeLuminance(color) > backgroundLuminance)) {
      return "Light-on-dark codes don't scan in some apps.";
    }
    // Checked before contrast: an image too thin to cover its dot fails however dark it is.
    const paintWarning = [
      ...this.getPaints().map((paint) => paint.getScanWarning()),
      ...[this.cornerFramePaint, this.cornerCenterPaint].map((paint) => paint.getCornerScanWarning()),
    ].find(Boolean);
    if (paintWarning) return paintWarning;
    const weakPaint = this.getPaints().find((paint) => paint.getContrast(background) < MIN_SCAN_CONTRAST);
    if (weakPaint) return weakPaint.getLowContrastWarning();
    if (this.margin < 2) return 'Margins under 2 can fail to scan on busy backgrounds.';
    return [
      ...[this.cornerFrameShape, this.cornerCenterShape].map((shape) => shape.getScanWarning()),
      ...this.getPaints().map((paint) => paint.getTestReminder()),
    ].find(Boolean) ?? '';
  }
}

// ---------- Symbol ----------

class QrSymbol {
  constructor(payload, errorCorrection, style, logo) {
    const qr = qrcode(0, errorCorrection);
    qr.addData(payload, 'Byte');
    qr.make();
    this.style = style;
    this.moduleCount = qr.getModuleCount();
    this.logoPlacement = logo ? new LogoPlacement(logo, this.moduleCount, style) : null;
    const matrix = new QrMatrix(qr, (row, col) => this.logoPlacement?.excludes(row, col) ?? false);
    this.qrSize = this.moduleCount + style.margin * 2;
    this.layout = style.frame.computeLayout(this.qrSize);
    this.backgroundRadius = style.getBackgroundRadius(this.qrSize);
    // Gradients and image fills span the module area, so dots and corners share one sweep.
    this.paintBox = new Rectangle(0, 0, this.moduleCount, this.moduleCount);
    this.layers = [
      new PaintedPath('qr-dots', style.dotPaint, style.dotShape.buildPath(matrix)),
      new PaintedPath('qr-corner-frames', style.cornerFramePaint, style.cornerFrameShape.buildPath(matrix)),
      new PaintedPath('qr-corner-centers', style.cornerCenterPaint, style.cornerCenterShape.buildPath(matrix)),
    ];
  }

  buildBackgroundPath() {
    const { margin } = this.style;
    return buildBackgroundPath(-margin, -margin, this.qrSize, this.backgroundRadius);
  }

  // preview: the live page may use cheap blob URLs; exports keep self-contained data URLs.
  createSvgMarkup({ preview = false } = {}) {
    const { style, layout } = this;
    const n = formatNumber;
    const defs = [];
    const paths = this.layers.map((layer) => {
      const svgPaint = layer.paint.createSvgPaint(layer.id, this.paintBox, preview);
      defs.push(svgPaint.defs);
      return `<path fill="${svgPaint.paint}" d="${layer.path}"/>`;
    });
    const defsMarkup = defs.join('');
    const background = style.background.isVisible ? style.background.createSvgPath(this.buildBackgroundPath()) : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(layout.width)} ${n(layout.height)}">`
      + (defsMarkup ? `<defs>${defsMarkup}</defs>` : '')
      + style.frame.createSvgMarkup(this)
      + `<g transform="translate(${n(layout.qrX + style.margin)} ${n(layout.qrY + style.margin)})">`
      + background
      + `<g shape-rendering="${style.getShapeRendering()}">${paths.join('')}</g>`
      + (this.logoPlacement ? this.logoPlacement.createSvgMarkup(preview) : '')
      + '</g></svg>\n';
  }

  // Scales so the longer side is exactly targetSize pixels.
  createPngCanvas(targetSize) {
    const { style, layout } = this;
    const scale = targetSize / Math.max(layout.width, layout.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(layout.width * scale);
    canvas.height = Math.round(layout.height * scale);
    const context = canvas.getContext('2d');
    context.scale(scale, scale);
    style.frame.draw(context, this);
    context.translate(layout.qrX + style.margin, layout.qrY + style.margin);
    if (style.background.isVisible) style.background.fill(context, this.buildBackgroundPath());
    for (const layer of this.layers) {
      context.fillStyle = layer.paint.createCanvasPaint(context, this.paintBox);
      context.fill(new Path2D(layer.path));
    }
    this.logoPlacement?.draw(context);
    return canvas;
  }

  createPngBlob(targetSize) {
    const canvas = this.createPngCanvas(targetSize);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  createPngDataUrl(targetSize) {
    return this.createPngCanvas(targetSize).toDataURL('image/png');
  }
}

class PaintedPath {
  constructor(id, paint, path) {
    this.id = id;
    this.paint = paint;
    this.path = path;
  }
}

function downloadBlob(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// ---------- Controls ----------

// A row of toggle buttons where exactly one item is selected. Items need a `label`.
// Fills a chip button for one item.
class BaseChipRenderer {
  constructor() {
    if (new.target === BaseChipRenderer) throw new TypeError('BaseChipRenderer is abstract');
  }

  // Class added to the chip row, for layouts that need more than a line of text.
  get rowClass() {
    return '';
  }

  fill(button, item) {
    throw new Error('fill() not implemented');
  }
}

class TextChipRenderer extends BaseChipRenderer {
  fill(button, item) {
    button.textContent = item.label;
  }
}

const TEXT_CHIP_RENDERER = new TextChipRenderer();

// A real sample code that shape pickers draw their previews from, so each option looks as it will in use.
class ShapePreviewSample {
  constructor() {
    this.matrix = null;
  }

  // Built on first use and shared by every preview.
  getMatrix() {
    if (!this.matrix) {
      const qr = qrcode(SHAPE_PREVIEW_VERSION, 'L');
      qr.addData(SHAPE_PREVIEW_DATA, 'Byte');
      qr.make();
      this.matrix = new QrMatrix(qr, () => false);
    }
    return this.matrix;
  }

  // An <svg> showing `area` (in modules) of the given shapes, drawn in the text colour.
  createSvg(area, shapes) {
    const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
    svg.setAttribute('viewBox', `${area.x} ${area.y} ${area.width} ${area.height}`);
    svg.setAttribute('aria-hidden', 'true');
    for (const shape of shapes) {
      const path = document.createElementNS(SVG_NAMESPACE, 'path');
      path.setAttribute('fill', 'currentColor');
      path.setAttribute('d', shape.buildPath(this.getMatrix()));
      svg.append(path);
    }
    return svg;
  }
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
// A version 2 code is 25 modules.
const SHAPE_PREVIEW_VERSION = 2;
const SHAPE_PREVIEW_DATA = 'https://qr.theboxofwires.com';
const SHAPE_PREVIEW_SAMPLE = new ShapePreviewSample();
// Data modules clear of the finders and the alignment pattern, few enough that corners and joins show at chip size.
const DOT_PREVIEW_AREA = new Rectangle(9, 9, 6, 6);
// The top-left finder (7 modules) with half a module of breathing room.
const CORNER_PREVIEW_AREA = new Rectangle(-0.5, -0.5, 8, 8);

// Shows each dot shape drawn on a patch of real QR data, so people can compare before picking.
class ModuleShapeChipRenderer extends BaseChipRenderer {
  get rowClass() {
    return 'previews';
  }

  fill(button, shape) {
    const label = document.createElement('span');
    label.textContent = shape.label;
    button.append(SHAPE_PREVIEW_SAMPLE.createSvg(DOT_PREVIEW_AREA, [shape]), label);
  }
}

class ChipGroup {
  constructor(container, items, onSelect, renderer = TEXT_CHIP_RENDERER) {
    this.items = items;
    this.onSelect = onSelect;
    this.selected = null;
    this.buttons = new Map();
    if (renderer.rowClass) container.classList.add(renderer.rowClass);
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      renderer.fill(button, item);
      button.addEventListener('click', () => this.select(item));
      this.buttons.set(item, button);
      container.append(button);
    }
  }

  select(item, { notify = true } = {}) {
    this.selected = item;
    for (const [candidate, button] of this.buttons) {
      button.setAttribute('aria-pressed', String(candidate === item));
    }
    if (notify) this.onSelect(item);
  }
}

class TabPane {
  constructor(element) {
    this.element = element;
    this.label = element.dataset.label;
  }
}

class ChoiceOption {
  constructor(id, label) {
    this.id = id;
    this.label = label;
  }
}

// A labelled setting whose value is saved in the style state under `key`.
class BaseControl {
  constructor(key, label, defaultValue) {
    if (new.target === BaseControl) throw new TypeError('BaseControl is abstract');
    this.key = key;
    this.label = label;
    this.defaultValue = defaultValue;
    this.onChange = () => {};
    this.element = null;
  }

  createContent() {
    throw new Error('createContent() not implemented');
  }

  getValue() {
    throw new Error('getValue() not implemented');
  }

  // Doesn't notify; callers that change values on the user's behalf notify themselves.
  setValue(value) {
    throw new Error('setValue() not implemented');
  }

  // Extra text after the label, e.g. a slider's current value.
  describeValue() {
    return '';
  }

  createElement() {
    this.element = document.createElement('div');
    this.element.className = 'field';
    this.caption = document.createElement('span');
    this.element.append(this.caption, this.createContent());
    this.setValue(this.defaultValue);
    return this.element;
  }

  updateCaption() {
    const description = this.describeValue();
    this.caption.textContent = description ? `${this.label} · ${description}` : this.label;
  }

  notify() {
    this.updateCaption();
    this.onChange(this);
  }

  setHidden(hidden) {
    this.element.hidden = hidden;
  }

  setDisabled(disabled) {
    this.element.classList.toggle('disabled', disabled);
    for (const input of this.element.querySelectorAll('input, button')) input.disabled = disabled;
  }
}

class ChoiceControl extends BaseControl {
  constructor(key, label, options, defaultId, { renderer = TEXT_CHIP_RENDERER } = {}) {
    super(key, label, defaultId);
    this.options = options;
    this.renderer = renderer;
  }

  createContent() {
    const container = document.createElement('div');
    container.className = 'chips';
    this.group = new ChipGroup(container, this.options, () => this.notify(), this.renderer);
    return container;
  }

  getSelected() {
    return this.group.selected;
  }

  getValue() {
    return this.group.selected.id;
  }

  setValue(id) {
    const option = this.options.find((candidate) => candidate.id === id);
    if (option) this.group.select(option, { notify: false });
    this.updateCaption();
  }
}

// Both corner parts picked together from a table: frames down the side, centres across the top,
// each cell drawn as that pair will look.
class CornerShapeControl extends BaseControl {
  constructor(key, label, { frames, centers }) {
    super(key, label, { frame: frames[0].id, center: centers[0].id });
    this.frames = frames;
    this.centers = centers;
    this.cells = [];
    this.selected = { frame: frames[0], center: centers[0] };
  }

  createContent() {
    const table = document.createElement('div');
    table.className = 'corner-table';
    table.style.setProperty('--columns', this.centers.length);
    table.append(this.createHeading('Frame \\ center', 'column'), ...this.centers.map((center) => this.createHeading(center.label, 'column')));
    for (const frame of this.frames) {
      table.append(this.createHeading(frame.label, 'row'));
      for (const center of this.centers) table.append(this.createCell(frame, center));
    }
    return table;
  }

  // direction: 'column' above the cells or 'row' beside them.
  createHeading(text, direction) {
    const heading = document.createElement('span');
    heading.className = `corner-heading ${direction}`;
    heading.textContent = text;
    return heading;
  }

  createCell(frame, center) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = `${frame.label} frame, ${center.label.toLowerCase()} center`;
    button.append(SHAPE_PREVIEW_SAMPLE.createSvg(CORNER_PREVIEW_AREA, [frame, center]));
    button.addEventListener('click', () => {
      this.select(frame, center);
      this.notify();
    });
    this.cells.push({ button, frame, center });
    return button;
  }

  select(frame, center) {
    this.selected = { frame, center };
    for (const cell of this.cells) {
      cell.button.setAttribute('aria-pressed', String(cell.frame === frame && cell.center === center));
    }
  }

  getSelected() {
    return this.selected;
  }

  getValue() {
    return { frame: this.selected.frame.id, center: this.selected.center.id };
  }

  setValue({ frame, center }) {
    const find = (options, id) => options.find((option) => option.id === id) ?? options[0];
    this.select(find(this.frames, frame), find(this.centers, center));
    this.updateCaption();
  }

  describeValue() {
    return `${this.selected.frame.label} frame, ${this.selected.center.label.toLowerCase()} center`;
  }
}

class RangeControl extends BaseControl {
  constructor(key, label, { min, max, step, defaultValue, unit = '' }) {
    super(key, label, defaultValue);
    this.range = { min, max, step };
    this.unit = unit;
  }

  createContent() {
    this.input = document.createElement('input');
    this.input.type = 'range';
    Object.assign(this.input, this.range);
    this.input.addEventListener('input', () => this.notify());
    return this.input;
  }

  describeValue() {
    return `${this.getValue()}${this.unit}`;
  }

  getValue() {
    return Number(this.input.value);
  }

  setValue(value) {
    this.input.value = value;
    this.updateCaption();
  }
}

class ToggleControl extends BaseControl {
  createElement() {
    this.element = document.createElement('label');
    this.element.className = 'field checkbox';
    this.input = document.createElement('input');
    this.input.type = 'checkbox';
    this.input.addEventListener('change', () => this.notify());
    this.caption = document.createElement('span');
    this.element.append(this.input, this.caption);
    this.setValue(this.defaultValue);
    return this.element;
  }

  getValue() {
    return this.input.checked;
  }

  setValue(value) {
    this.input.checked = Boolean(value);
    this.updateCaption();
  }
}

class TextControl extends BaseControl {
  constructor(key, label, { placeholder = '', maxLength = 40 } = {}) {
    super(key, label, '');
    this.placeholder = placeholder;
    this.maxLength = maxLength;
  }

  createContent() {
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.placeholder = this.placeholder;
    this.input.maxLength = this.maxLength;
    this.input.spellcheck = false;
    this.input.addEventListener('input', () => this.notify());
    return this.input;
  }

  getValue() {
    return this.input.value.trim();
  }

  setValue(value) {
    this.input.value = value;
    this.updateCaption();
  }
}

// Swatch (opens the shared picker) plus a hex box for typing or pasting exact colours.
// allowAlpha adds opacity: values may be "#rrggbbaa". suggestsLogoColors offers the logo's colours in the picker.
class ColorControl extends BaseControl {
  constructor(key, label, defaultValue, picker, { allowAlpha = false, suggestsLogoColors = true } = {}) {
    super(key, label, defaultValue);
    this.picker = picker;
    this.allowAlpha = allowAlpha;
    this.suggestsLogoColors = suggestsLogoColors;
    this.value = defaultValue;
  }

  normalize(text) {
    return normalizeHex(text, { allowAlpha: this.allowAlpha });
  }

  createContent() {
    const row = document.createElement('div');
    row.className = 'color-input';
    this.swatch = document.createElement('button');
    this.swatch.type = 'button';
    this.swatch.className = 'swatch';
    this.swatch.setAttribute('aria-label', `Pick ${this.label.toLowerCase()} color`);
    this.swatch.addEventListener('click', () => this.picker.toggle(this, this.swatch));
    this.hexInput = document.createElement('input');
    this.hexInput.type = 'text';
    this.hexInput.className = 'hex';
    this.hexInput.maxLength = this.allowAlpha ? 9 : 7;
    this.hexInput.spellcheck = false;
    this.hexInput.setAttribute('aria-label', `${this.label} hex color`);
    this.hexInput.addEventListener('input', () => {
      const hex = this.normalize(this.hexInput.value);
      this.hexInput.classList.toggle('invalid', !hex);
      if (hex) this.applyColor(hex, { updateHexInput: false });
    });
    this.hexInput.addEventListener('blur', () => this.setValue(this.value));
    row.append(this.swatch, this.hexInput);
    return row;
  }

  getValue() {
    return this.value;
  }

  setValue(value, { updateHexInput = true } = {}) {
    this.value = this.normalize(value) ?? this.defaultValue;
    // An inset shadow paints the colour over the swatch's checkerboard, so opacity shows.
    this.swatch.style.boxShadow = `inset 0 0 0 100px ${this.value}`;
    if (updateHexInput) {
      this.hexInput.value = this.value;
      this.hexInput.classList.remove('invalid');
    }
    this.updateCaption();
  }

  applyColor(hex, options) {
    this.setValue(hex, options);
    this.picker.syncFrom(this);
    this.notify();
  }
}

// One floating colour picker shared by every ColorControl.
class ColorPicker {
  constructor() {
    this.control = null;
    this.anchor = null;
    this.color = new HsvColor(0, 0, 0);
    this.alpha = 1;
    this.suggestionColors = [];
    this.element = document.createElement('div');
    this.element.className = 'picker';
    this.element.hidden = true;
    this.area = document.createElement('div');
    this.area.className = 'picker-area';
    this.thumb = document.createElement('div');
    this.thumb.className = 'picker-thumb';
    this.area.append(this.thumb);
    this.hue = document.createElement('input');
    this.hue.type = 'range';
    this.hue.className = 'picker-hue';
    Object.assign(this.hue, { min: 0, max: 359, step: 1 });
    this.hue.setAttribute('aria-label', 'Hue');
    this.alphaInput = document.createElement('input');
    this.alphaInput.type = 'range';
    this.alphaInput.className = 'picker-alpha';
    Object.assign(this.alphaInput, { min: 0, max: 100, step: 1 });
    this.alphaInput.setAttribute('aria-label', 'Opacity');
    this.suggestions = document.createElement('div');
    this.suggestions.className = 'picker-suggestions';
    this.suggestions.hidden = true;
    const suggestionsLabel = document.createElement('span');
    suggestionsLabel.textContent = 'From your logo';
    this.suggestionRow = document.createElement('div');
    this.suggestionRow.className = 'chips';
    this.suggestions.append(suggestionsLabel, this.suggestionRow);
    this.suggestionButtons = new SwatchButtonRow(this.suggestionRow, (hex) => {
      this.color = HsvColor.fromHex(hex);
      this.apply();
    });
    this.element.append(this.area, this.hue, this.alphaInput, this.suggestions);
    if ('EyeDropper' in window) this.element.append(this.createEyedropperButton());
    document.body.append(this.element);
    this.bindEvents();
  }

  createEyedropperButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = 'Pick from screen';
    button.addEventListener('click', async () => {
      try {
        const { sRGBHex } = await new EyeDropper().open();
        this.color = HsvColor.fromHex(normalizeHex(sRGBHex));
        this.apply();
      } catch {
        // Cancelled with Escape.
      }
    });
    return button;
  }

  bindEvents() {
    const pickFromArea = (event) => {
      const bounds = this.area.getBoundingClientRect();
      const clamp = (value) => Math.min(1, Math.max(0, value));
      this.color.saturation = clamp((event.clientX - bounds.left) / bounds.width);
      this.color.value = 1 - clamp((event.clientY - bounds.top) / bounds.height);
      this.apply();
    };
    this.area.addEventListener('pointerdown', (event) => {
      this.area.setPointerCapture(event.pointerId);
      pickFromArea(event);
    });
    this.area.addEventListener('pointermove', (event) => {
      if (this.area.hasPointerCapture(event.pointerId)) pickFromArea(event);
    });
    this.hue.addEventListener('input', () => {
      this.color.hue = Number(this.hue.value);
      this.apply();
    });
    this.alphaInput.addEventListener('input', () => {
      this.alpha = Number(this.alphaInput.value) / 100;
      this.apply();
    });
    document.addEventListener('pointerdown', (event) => {
      if (!this.element.hidden && !this.element.contains(event.target) && !this.anchor.contains(event.target)) this.close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.close();
    });
  }

  toggle(control, anchor) {
    if (!this.element.hidden && this.control === control) {
      this.close();
      return;
    }
    this.control = control;
    this.anchor = anchor;
    this.alphaInput.hidden = !control.allowAlpha;
    this.updateSuggestionsVisibility();
    this.syncFrom(control);
    this.element.hidden = false;
    const bounds = anchor.getBoundingClientRect();
    const left = Math.min(bounds.left, document.documentElement.clientWidth - this.element.offsetWidth - 8);
    this.element.style.left = `${Math.max(8, left) + window.scrollX}px`;
    this.element.style.top = `${bounds.bottom + 6 + window.scrollY}px`;
  }

  close() {
    this.element.hidden = true;
  }

  setSuggestions(colors) {
    this.suggestionColors = colors;
    this.suggestionButtons.show(colors.map((color) => ({ label: '', swatches: [color], value: color })));
    this.updateSuggestionsVisibility();
  }

  updateSuggestionsVisibility() {
    this.suggestions.hidden = !this.suggestionColors.length || !this.control?.suggestsLogoColors;
  }

  // Keeps the picker in step when the open control changes some other way (hex box, preset).
  syncFrom(control) {
    if (control !== this.control) return;
    const { color, alpha } = splitAlpha(control.getValue());
    this.alpha = alpha;
    const next = HsvColor.fromHex(color);
    // Greys have no hue of their own; keep the slider where the user left it.
    if (next.saturation === 0 || next.value === 0) next.hue = this.color.hue;
    this.color = next;
    this.render();
  }

  apply() {
    this.render();
    this.control.setValue(withAlpha(this.color.toHex(), this.control.allowAlpha ? this.alpha : 1));
    this.control.notify();
  }

  render() {
    this.area.style.backgroundColor = new HsvColor(this.color.hue, 1, 1).toHex();
    this.thumb.style.left = `${this.color.saturation * 100}%`;
    this.thumb.style.top = `${(1 - this.color.value) * 100}%`;
    this.thumb.style.backgroundColor = this.color.toHex();
    this.hue.value = Math.round(this.color.hue);
    this.alphaInput.value = Math.round(this.alpha * 100);
    const hex = this.color.toHex();
    this.alphaInput.style.setProperty('--picker-color', hex);
    this.alphaInput.style.setProperty('--picker-color-clear', `${hex}00`);
  }
}

// Shows or enables some controls depending on other settings.
class BaseControlRule {
  constructor(keys, isActive) {
    if (new.target === BaseControlRule) throw new TypeError('BaseControlRule is abstract');
    this.keys = keys;
    this.isActive = isActive;
  }

  applyTo(control, active) {
    throw new Error('applyTo() not implemented');
  }
}

class ShowWhenRule extends BaseControlRule {
  applyTo(control, active) { control.setHidden(!active); }
}

class EnableWhenRule extends BaseControlRule {
  applyTo(control, active) { control.setDisabled(!active); }
}

class ControlSection {
  constructor(containerId, controls) {
    this.containerId = containerId;
    this.controls = controls;
  }
}

class StyleSettings {
  constructor(sections, rules, onChange) {
    this.rules = rules;
    this.logo = null;
    this.controls = new Map();
    for (const section of sections) {
      const container = document.getElementById(section.containerId);
      for (const control of section.controls) {
        container.append(control.createElement());
        control.onChange = () => {
          this.applyRules();
          onChange(control);
        };
        this.controls.set(control.key, control);
      }
    }
    this.applyRules();
  }

  get(key) {
    return this.controls.get(key).getValue();
  }

  getSelected(key) {
    return this.controls.get(key).getSelected();
  }

  getControl(key) {
    return this.controls.get(key);
  }

  getState() {
    return Object.fromEntries([...this.controls].map(([key, control]) => [key, control.getValue()]));
  }

  // Unknown keys are ignored, so old saved styles and links keep working.
  setState(state) {
    for (const [key, value] of Object.entries(state)) this.controls.get(key)?.setValue(value);
    this.applyRules();
  }

  get hasLogo() {
    return Boolean(this.logo);
  }

  setLogo(logo) {
    this.logo = logo;
    this.applyRules();
  }

  applyRules() {
    for (const rule of this.rules) {
      const active = rule.isActive(this);
      for (const key of rule.keys) rule.applyTo(this.controls.get(key), active);
    }
  }
}

// A row of one-click buttons that each set some colours; `swatches` are drawn on the button.
class SwatchButtonRow {
  constructor(container, onPick) {
    this.container = container;
    this.onPick = onPick;
  }

  show(entries) {
    this.container.replaceChildren(...entries.map((entry) => this.createButton(entry)));
  }

  createButton({ label, swatches, value }) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'swatch-chip';
    const swatch = document.createElement('span');
    swatch.className = 'chip-swatch';
    const step = 100 / swatches.length;
    swatch.style.background = `linear-gradient(135deg, ${swatches.map((color, i) => `${color} ${i * step}% ${(i + 1) * step}%`).join(', ')})`;
    button.append(swatch);
    if (label) button.append(label);
    else button.setAttribute('aria-label', `Use ${swatches[0]}`);
    button.title = label || swatches[0];
    button.addEventListener('click', () => this.onPick(value));
    return button;
  }
}

// Lays an invisible PNG over the live SVG while the pointer is on it, so the browser's own
// image drag works (to the desktop, chat apps, documents) in every browser. It stays
// invisible because canvas anti-aliasing differs slightly from the SVG's crisp edges.
class DragExport {
  constructor(container, image, { getSymbol, getFilename, getPixelSize }) {
    this.container = container;
    this.image = image;
    this.getSymbol = getSymbol;
    this.getFilename = getFilename;
    this.getPixelSize = getPixelSize;
    this.isReady = false;
    for (const type of ['pointerenter', 'pointermove', 'pointerdown']) {
      container.addEventListener(type, () => this.prepare());
    }
    image.addEventListener('dragstart', (event) => {
      // Chromium uses this to name the file dropped on the desktop.
      event.dataTransfer.setData('DownloadURL', `image/png:${this.getFilename()}:${image.src}`);
      // The PNG itself is transparent on screen, so show the visible code as the drag ghost.
      event.dataTransfer.setDragImage(container, event.offsetX, event.offsetY);
    });
  }

  invalidate() {
    this.isReady = false;
    this.image.hidden = true;
  }

  prepare() {
    const symbol = this.getSymbol();
    if (this.isReady || !symbol) return;
    this.image.src = symbol.createPngDataUrl(Math.min(this.getPixelSize(), DRAG_MAX_PIXELS));
    this.image.hidden = false;
    this.isReady = true;
  }
}

// Bigger drags stall the pointer while the PNG is encoded.
const DRAG_MAX_PIXELS = 2048;

// ---------- App ----------

class QrApp {
  constructor({ types, sections, rules, picker }) {
    this.types = types;
    this.sections = sections;
    this.rules = rules;
    this.picker = picker;
    this.activeType = null;
    this.symbol = null;
    this.logo = null;
    this.chosenErrorCorrection = null;
    this.isErrorCorrectionLocked = false;
    this.renderQueued = false;
    this.elements = {
      tabs: document.getElementById('tabs'),
      types: document.getElementById('types'),
      fields: document.getElementById('fields'),
      swapColors: document.getElementById('swap-colors'),
      contrast: document.getElementById('contrast'),
      eccNote: document.getElementById('ecc-note'),
      logoInput: document.getElementById('logo-input'),
      logoName: document.getElementById('logo-name'),
      logoRemove: document.getElementById('logo-remove'),
      logoHint: document.getElementById('logo-hint'),
      code: document.getElementById('code'),
      preview: document.getElementById('preview'),
      dragImage: document.getElementById('drag-image'),
      status: document.getElementById('status'),
      downloadPng: document.getElementById('download-png'),
      downloadSvg: document.getElementById('download-svg'),
      copyPng: document.getElementById('copy-png'),
    };
  }

  start() {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    this.settings = new StyleSettings(this.sections, this.rules, () => this.onStyleChange());
    this.dragExport = new DragExport(this.elements.code, this.elements.dragImage, {
      getSymbol: () => this.symbol,
      getFilename: () => this.getFilename('png'),
      getPixelSize: () => this.getPixelSize(),
    });
    const panes = [...document.querySelectorAll('[data-pane]')].map((element) => new TabPane(element));
    new ChipGroup(this.elements.tabs, panes, (pane) => this.showPane(panes, pane)).select(panes[0]);
    new ChipGroup(this.elements.types, this.types, (type) => this.selectType(type)).select(this.types[0]);
    this.bindEvents();
  }

  bindEvents() {
    const { fields, swapColors, logoInput, logoRemove, downloadPng, downloadSvg, copyPng } = this.elements;
    fields.addEventListener('input', () => this.queueRender());
    fields.addEventListener('submit', (event) => event.preventDefault());
    swapColors.addEventListener('click', () => this.swapColors());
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

  applyStyle(state) {
    this.settings.setState(state);
    this.onStyleChange();
  }

  onStyleChange() {
    this.updateErrorCorrectionLock();
    this.updateSwapButton();
    this.queueRender();
  }

  // Only on upload: switching how the image is used keeps the colours the user has.
  applyLogoUseStyle() {
    if (this.logo) this.settings.setState(this.settings.getSelected('logoUse').createStyleChanges(this.logo));
  }

  // Swapping needs a dot colour to trade with the background.
  updateSwapButton() {
    this.elements.swapColors.hidden = !isDotColorUsed(this.settings);
  }

  // Non-null only while the logo is drawn in the middle of the code.
  getPlacedLogo() {
    return this.logo && this.settings.getSelected('logoUse').placesImage ? this.logo : null;
  }

  // Show the level actually used while a centred logo forces it, and restore the user's pick after.
  updateErrorCorrectionLock() {
    const ecc = this.settings.getControl('ecc');
    const locked = Boolean(this.getPlacedLogo());
    if (locked && !this.isErrorCorrectionLocked) {
      this.chosenErrorCorrection = ecc.getValue();
      ecc.setValue(LOGO_ERROR_CORRECTION);
    }
    if (!locked && this.isErrorCorrectionLocked) ecc.setValue(this.chosenErrorCorrection);
    this.isErrorCorrectionLocked = locked;
    this.elements.eccNote.hidden = !locked;
  }

  // Dot and background colours trade places; corners that matched the dots follow them.
  swapColors() {
    const { dots, background, cornerFrame, cornerCenter } = this.settings.getState();
    // The background keeps its opacity; dots are always opaque.
    const { color: backgroundColor, alpha } = splitAlpha(background);
    const followDots = (color) => (color === dots ? backgroundColor : color);
    this.applyStyle({
      dots: backgroundColor,
      background: withAlpha(dots, alpha),
      cornerFrame: followDots(cornerFrame),
      cornerCenter: followDots(cornerCenter),
    });
  }

  async loadLogo(file) {
    if (!file) return;
    let logo;
    try {
      logo = await LogoOverlay.loadFile(file);
    } catch {
      this.setLogo(null, '');
      this.setStatus("That file couldn't be read as an image.", 'error');
      return;
    }
    this.setLogo(logo, file.name);
  }

  setLogo(logo, name) {
    const { logoInput, logoName, logoRemove, logoHint } = this.elements;
    this.logo?.release();
    this.logo = logo;
    logoInput.value = '';
    logoName.textContent = logo ? name : 'None';
    logoRemove.hidden = !logo;
    logoHint.hidden = Boolean(logo);
    this.settings.setLogo(logo);
    this.applyLogoUseStyle();
    this.updateErrorCorrectionLock();
    this.updateSwapButton();
    this.picker.setSuggestions(logo?.palette ?? []);
    this.render();
  }

  readStyle() {
    const settings = this.settings;
    const basePaint = new Paint(settings.getSelected('fill'), settings.get('dots'), settings.get('dotsEnd'), settings.get('angle'));
    const background = new BackgroundPaint(settings.get('background'));
    const logoUse = settings.getSelected('logoUse');
    const dotPaint = this.logo
      ? logoUse.createDotPaint(basePaint, this.logo, {
        backgroundColor: background.getEffectiveColor(),
        // The dot colour shows through the image's see-through parts, so it carries over between uses.
        backdropColor: settings.get('dots'),
        darkness: settings.get('logoDarken') / 100,
      })
      : basePaint;
    // The corner colour settings are hidden while a logo is set, so corners follow the dots then.
    const linked = settings.get('linkCorners') || Boolean(this.logo);
    const solid = new SolidFill();
    const corners = settings.getSelected('cornerShapes');
    const chosenShapes = { dot: settings.getSelected('dotShape'), cornerFrame: corners.frame, cornerCenter: corners.center };
    const shapes = this.logo ? logoUse.createShapes(chosenShapes) : chosenShapes;
    return new QrStyle({
      dotPaint,
      cornerFramePaint: linked ? dotPaint : new Paint(solid, settings.get('cornerFrame')),
      cornerCenterPaint: linked ? dotPaint : new Paint(solid, settings.get('cornerCenter')),
      background,
      dotShape: shapes.dot,
      cornerFrameShape: shapes.cornerFrame,
      cornerCenterShape: shapes.cornerCenter,
      margin: settings.get('margin'),
      roundness: settings.get('roundness'),
      frame: settings.getSelected('frame'),
      frameLabel: settings.get('frameLabel'),
      frameColor: settings.get('frameColor'),
      logoSize: settings.get('logoSize'),
      logoPadding: settings.get('logoPadding'),
      logoBacking: settings.getSelected('logoBacking'),
    });
  }

  getErrorCorrection() {
    return this.getPlacedLogo() ? LOGO_ERROR_CORRECTION : this.settings.get('ecc');
  }

  getPixelSize() {
    return Number(this.settings.get('pngSize'));
  }

  getFilename(extension) {
    return `qr-${this.activeType.id}.${extension}`;
  }

  // Coalesces bursts of input events (e.g. a large paste or a slider drag) into one render per frame.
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
    const style = this.readStyle();
    this.showContrast(style);
    const typedPayload = this.activeType.createPayload();
    const payload = typedPayload || this.activeType.createExamplePayload();
    this.symbol = null;
    this.dragExport.invalidate();
    if (!payload) {
      this.showSymbol(null);
      this.setStatus('');
      return;
    }
    try {
      this.symbol = new QrSymbol(payload, this.getErrorCorrection(), style, this.getPlacedLogo());
    } catch (error) {
      const advice = this.getPlacedLogo() ? 'Shorten it or remove the logo.' : 'Shorten it or lower error correction.';
      this.showSymbol(null);
      this.setStatus(`Too much data for a QR code. ${advice}`, 'error');
      return;
    }
    this.showSymbol(this.symbol);
    const warning = style.findScanWarning();
    const size = `${this.symbol.moduleCount}×${this.symbol.moduleCount} modules · ${new TextEncoder().encode(payload).length} bytes`;
    const info = typedPayload ? size : 'Example code. Start typing to make your own.';
    this.setStatus(warning || info, warning ? 'warning' : '');
  }

  showContrast(style) {
    const { contrast } = this.elements;
    const ratio = style.getMinContrast();
    const grade = ContrastGrade.find(ratio);
    const basis = style.background.isOpaque ? '' : ' (on white)';
    contrast.textContent = `Contrast ${ratio.toFixed(1)}:1${basis} · ${grade.label}`;
    contrast.classList.toggle('warning', grade.isWarning);
  }

  setStatus(message, kind = '') {
    const { status } = this.elements;
    status.textContent = message;
    status.classList.toggle('error', kind === 'error');
    status.classList.toggle('warning', kind === 'warning');
  }

  showSymbol(symbol) {
    const { code, preview, downloadPng, downloadSvg, copyPng } = this.elements;
    code.classList.toggle('empty', !symbol);
    code.classList.toggle('transparent', Boolean(symbol && !symbol.style.background.isOpaque));
    for (const button of [downloadPng, downloadSvg, copyPng]) button.disabled = !symbol;
    // Safe: the markup is built only from numbers, normalized hex colours, escaped label text
    // and URLs this page created; the CSP also blocks any script.
    preview.innerHTML = symbol ? symbol.createSvgMarkup({ preview: true }) : '';
  }

  async downloadPng() {
    downloadBlob(await this.symbol.createPngBlob(this.getPixelSize()), this.getFilename('png'));
  }

  downloadSvg() {
    downloadBlob(new Blob([this.symbol.createSvgMarkup()], { type: 'image/svg+xml' }), this.getFilename('svg'));
  }

  async copyPng() {
    const { copyPng } = this.elements;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.symbol.createPngBlob(this.getPixelSize()) })]);
      this.flashLabel(copyPng, 'Copied');
    } catch {
      this.flashLabel(copyPng, 'Copy failed');
    }
  }

  flashLabel(button, text) {
    button.dataset.label ??= button.textContent;
    button.textContent = text;
    clearTimeout(button.flashTimer);
    button.flashTimer = setTimeout(() => { button.textContent = button.dataset.label; }, 1500);
  }
}

const picker = new ColorPicker();
const choice = (id, label) => new ChoiceOption(id, label);

new QrApp({
  picker,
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
  sections: [
    new ControlSection('section-colors', [
      new ColorControl('dots', 'Dots', '#000000', picker),
      // Logo colours on the background would hide the logo against it.
      new ColorControl('background', 'Background', '#ffffff', picker, { allowAlpha: true, suggestsLogoColors: false }),
      new ColorControl('cornerFrame', 'Corner frame', '#000000', picker),
      new ColorControl('cornerCenter', 'Corner center', '#000000', picker),
    ]),
    new ControlSection('section-color-options', [
      new ToggleControl('linkCorners', 'Corners match dots', true),
    ]),
    new ControlSection('section-fill', [
      new ChoiceControl('fill', 'Dot fill', [new SolidFill(), new LinearGradientFill(), new RadialGradientFill()], 'solid'),
      new ColorControl('dotsEnd', 'Gradient end', '#6d5dfc', picker),
      new RangeControl('angle', 'Angle', { min: 0, max: 345, step: 15, defaultValue: 45, unit: '°' }),
    ]),
    new ControlSection('section-shapes', [
      new ChoiceControl('dotShape', 'Dots', [
        new SquareModuleShape(), new RoundedModuleShape(), new ClassyModuleShape(),
        new DotModuleShape(), new SmallSquareModuleShape(), new DiamondModuleShape(),
        new VerticalBarModuleShape(), new HorizontalBarModuleShape(),
      ], 'square', { renderer: new ModuleShapeChipRenderer() }),
      new CornerShapeControl('cornerShapes', 'Corners', {
        frames: [new SquareCornerFrameShape(), new RoundedCornerFrameShape(), new CircleCornerFrameShape(), new LeafCornerFrameShape()],
        centers: [
          new SquareCornerCenterShape(), new RoundedCornerCenterShape(), new CircleCornerCenterShape(),
          new LeafCornerCenterShape(), new DiamondCornerCenterShape(),
        ],
      }),
    ]),
    new ControlSection('section-logo', [
      new ChoiceControl('logoUse', 'Use the image', [new CenterLogoUse(), new FillLogoUse(), new StampLogoUse()], 'center'),
      new RangeControl('logoDarken', 'Darken image', { min: 0, max: 90, step: 5, defaultValue: 0, unit: '%' }),
      new RangeControl('logoSize', 'Size', { min: 10, max: 30, step: 1, defaultValue: 22, unit: '%' }),
      new ChoiceControl('logoBacking', 'Backing', [
        new SquareLogoBacking(), new CircleLogoBacking(), new NoLogoBacking(),
      ], 'square'),
      new RangeControl('logoPadding', 'Padding', { min: 0, max: 2, step: 0.25, defaultValue: 0.5, unit: ' modules' }),
    ]),
    new ControlSection('section-frame', [
      new ChoiceControl('frame', 'Frame', [new NoFrame(), new BorderFrame(), new LabelBelowFrame(), new LabelAboveFrame()], 'none'),
      new TextControl('frameLabel', 'Label', { placeholder: FRAME_LABEL_FALLBACK, maxLength: 24 }),
      new ColorControl('frameColor', 'Frame color', '#000000', picker),
      new RangeControl('margin', 'Margin', { min: 0, max: 8, step: 1, defaultValue: 4, unit: ' modules' }),
      new RangeControl('roundness', 'Rounded background', { min: 0, max: 100, step: 5, defaultValue: 0, unit: '%' }),
    ]),
    new ControlSection('section-export', [
      new ChoiceControl('pngSize', 'PNG size', ['512', '1024', '2048', '4096'].map((size) => choice(size, `${size} px`)), '1024'),
      new ChoiceControl('ecc', 'Error correction', [
        choice('L', 'Low 7%'), choice('M', 'Medium 15%'), choice('Q', 'Quartile 25%'), choice('H', 'High 30%'),
      ], 'M'),
    ]),
  ],
  rules: [
    // Hidden, not reset: the values come back if the image stops painting the dots.
    new ShowWhenRule(['dots'], isDotColorUsed),
    new ShowWhenRule(['fill'], (settings) => !isImageInDots(settings)),
    new ShowWhenRule(['dotsEnd'], (settings) => !isImageInDots(settings) && settings.getSelected('fill').hasEndColor),
    new ShowWhenRule(['angle'], (settings) => !isImageInDots(settings) && settings.getSelected('fill').hasAngle),
    new EnableWhenRule(['cornerFrame', 'cornerCenter'], (settings) => !settings.get('linkCorners')),
    // Hidden, not reset, so the corner colours come back when the logo is removed.
    new ShowWhenRule(['linkCorners', 'cornerFrame', 'cornerCenter'], (settings) => !settings.hasLogo),
    new ShowWhenRule(['logoDarken'], (settings) => isLogoUsedFor(settings, 'recolorsImage')),
    new ShowWhenRule(['dotShape', 'cornerShapes'], (settings) => !isLogoUsedFor(settings, 'replacesShapes')),
    new ShowWhenRule(['frameLabel'], (settings) => settings.getSelected('frame').hasLabel),
    new ShowWhenRule(['frameColor'], (settings) => settings.getSelected('frame').isVisible),
    new ShowWhenRule(['logoUse'], (settings) => settings.hasLogo),
    new ShowWhenRule(['logoSize', 'logoBacking', 'logoPadding'], (settings) => settings.hasLogo && settings.getSelected('logoUse').placesImage),
    new EnableWhenRule(['ecc'], (settings) => !(settings.hasLogo && settings.getSelected('logoUse').placesImage)),
  ],
}).start();

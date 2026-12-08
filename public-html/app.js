'use strict';

// ---------- Form fields ----------

class BaseField {
  constructor(name, label) {
    if (new.target === BaseField) throw new TypeError('BaseField is abstract');
    this.name = name;
    this.label = label;
    this.input = null;
  }

  createInput() {
    throw new Error('createInput() not implemented');
  }

  createElement() {
    const wrapper = document.createElement('label');
    wrapper.className = 'field';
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
  constructor(name, label, { type = 'text', placeholder = '', inputMode = '' } = {}) {
    super(name, label);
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
      new TextField('firstName', 'First name'),
      new TextField('lastName', 'Last name'),
      new TextField('phone', 'Phone', { type: 'tel', inputMode: 'tel' }),
      new TextField('email', 'Email', { type: 'email', inputMode: 'email' }),
      new TextField('organization', 'Organization'),
      new TextField('title', 'Job title'),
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

// ---------- Rendering ----------

const QUIET_ZONE = 4;
const PNG_TARGET_SIZE = 1024;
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

  // The white backing behind the image: at least half a module of padding, snapped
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
    return `<rect x="${background.x}" y="${background.y}" width="${background.width}" height="${background.height}" fill="#fff"/>`
      + `<image href="${this.dataUrl}" x="${image.x}" y="${image.y}" width="${image.width}" height="${image.height}"/>`;
  }

  // Expects a context already scaled to module units.
  draw(context, symbol) {
    const background = this.computeBackground(symbol);
    const image = this.computeImage(symbol);
    context.fillStyle = '#fff';
    context.fillRect(background.x, background.y, background.width, background.height);
    context.drawImage(this.image, image.x, image.y, image.width, image.height);
  }
}

class QrSymbol {
  constructor(payload, errorCorrection, logo) {
    const qr = qrcode(0, errorCorrection);
    qr.addData(payload, 'Byte');
    qr.make();
    this.logo = logo;
    this.moduleCount = qr.getModuleCount();
    this.size = this.moduleCount + QUIET_ZONE * 2;
    this.pathData = QrSymbol.buildPathData(qr, this.moduleCount);
  }

  // One subpath per horizontal run of dark modules keeps the path short.
  static buildPathData(qr, moduleCount) {
    const parts = [];
    for (let row = 0; row < moduleCount; row++) {
      let col = 0;
      while (col < moduleCount) {
        if (!qr.isDark(row, col)) { col++; continue; }
        const start = col;
        while (col < moduleCount && qr.isDark(row, col)) col++;
        parts.push(`M${start + QUIET_ZONE} ${row + QUIET_ZONE}h${col - start}v1h${start - col}z`);
      }
    }
    return parts.join('');
  }

  createSvgMarkup() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.size} ${this.size}" shape-rendering="crispEdges">`
      + `<rect width="${this.size}" height="${this.size}" fill="#fff"/>`
      + `<path fill="#000" d="${this.pathData}"/>`
      + (this.logo ? this.logo.createSvgMarkup(this) : '')
      + '</svg>\n';
  }

  createPngBlob() {
    const scale = Math.max(1, Math.ceil(PNG_TARGET_SIZE / this.size));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.size * scale;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.fillStyle = '#000';
    context.fill(new Path2D(this.pathData));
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

// ---------- App ----------

class QrApp {
  constructor(types) {
    this.types = types;
    this.activeType = null;
    this.symbol = null;
    this.logo = null;
    this.chosenErrorCorrection = null;
    this.renderQueued = false;
    this.elements = {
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
    this.createTypeButtons();
    this.bindEvents();
    this.selectType(this.types[0]);
  }

  createTypeButtons() {
    this.typeButtons = new Map();
    for (const type of this.types) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = type.label;
      button.addEventListener('click', () => this.selectType(type));
      this.typeButtons.set(type, button);
      this.elements.types.append(button);
    }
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

  selectType(type) {
    this.activeType = type;
    for (const [candidate, button] of this.typeButtons) {
      button.setAttribute('aria-pressed', String(candidate === type));
    }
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
      this.elements.status.textContent = "That file couldn't be read as an image.";
      this.elements.status.classList.add('error');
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
    const payload = this.activeType.createPayload();
    this.symbol = null;
    if (!payload) {
      this.showSymbol(null, '');
      return;
    }
    try {
      this.symbol = new QrSymbol(payload, this.elements.ecc.value, this.logo);
      this.showSymbol(this.symbol, `${this.symbol.moduleCount}×${this.symbol.moduleCount} modules · ${new TextEncoder().encode(payload).length} bytes`);
    } catch (error) {
      const advice = this.logo ? 'Shorten it or remove the logo.' : 'Shorten it or lower error correction.';
      this.showSymbol(null, `Too much data for a QR code. ${advice}`, true);
    }
  }

  showSymbol(symbol, message, isError = false) {
    const { code, svg, background, modules, logoBackground, logoImage, status, downloadPng, downloadSvg, copyPng } = this.elements;
    code.classList.toggle('empty', !symbol);
    status.textContent = message;
    status.classList.toggle('error', isError);
    for (const button of [downloadPng, downloadSvg, copyPng]) button.disabled = !symbol;
    if (!symbol) return;
    svg.setAttribute('viewBox', `0 0 ${symbol.size} ${symbol.size}`);
    background.setAttribute('width', symbol.size);
    background.setAttribute('height', symbol.size);
    modules.setAttribute('d', symbol.pathData);
    logoBackground.toggleAttribute('hidden', !symbol.logo);
    logoImage.toggleAttribute('hidden', !symbol.logo);
    if (!symbol.logo) return;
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

new QrApp([
  new UrlQrType(),
  new TextQrType(),
  new WifiQrType(),
  new EmailQrType(),
  new PhoneQrType(),
  new SmsQrType(),
  new ContactQrType(),
  new LocationQrType(),
]).start();

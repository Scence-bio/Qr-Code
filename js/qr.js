/* What a code holds and how it is drawn. The preview and the downloads use the same drawing. */
const QR = (() => {
  const BRAND = '#8f1d31';
  const FONT = 'Poppins, "Noto Sans Arabic", Arial, sans-serif';

  /* Kurdish and Arabic digits become 0-9; direction marks that a paste brings along are dropped. */
  const plain = (value) => String(value || '')
    .replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x660)
    .replace(/[\u06f0-\u06f9]/g, (d) => d.charCodeAt(0) - 0x6f0)
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim();

  const dial = (value) => plain(value)
    .replace(/[^\d+*#]/g, '')
    .replace(/(?!^)\+/g, '')
    .replace(/^00/, '+')
    .replace(/^\+9640/, '+964');

  /* wa.me takes the number with its country code only. */
  const international = (value) => {
    const number = dial(value);
    if (/^07\d{9}$/.test(number)) return '964' + number.slice(1);
    if (/^7\d{9}$/.test(number)) return '964' + number;
    return number.replace('+', '');
  };

  const degree = (value, limit) => {
    const n = plain(value).replace('\u066b', '.').replace(',', '.');
    return /^-?\d+(\.\d+)?$/.test(n) && Math.abs(n) <= limit ? n : '';
  };

  const SCHEME = /^(?:[a-z][a-z0-9+.-]*:\/\/|(?:mailto|tel|sms|smsto|geo|viber|tg|whatsapp):)/i;

  function link(value) {
    let url = String(value || '').trim();
    if (!url) return '';
    if (!SCHEME.test(url)) url = 'https://' + url;
    const chat = url.match(/^https?:\/\/(?:www\.)?(wa|t)\.me\/@?([^?#]*)(.*)$/i);
    if (chat) {
      const who = chat[1].toLowerCase() === 'wa' && !/[a-z]/i.test(chat[2]) ? international(chat[2]) : chat[2].trim();
      if (!who) return '';
      url = `https://${chat[1].toLowerCase()}.me/${who}${chat[3]}`;
    }
    try {
      const parsed = new URL(url);
      if (/^https?:$/.test(parsed.protocol) && !/^(localhost|.+\..+)$/.test(parsed.hostname)) return '';
      return /[^\x21-\x7e]/.test(url) ? parsed.href : url;
    } catch (e) {
      return '';
    }
  }

  const wifiPart = (s) => s.replace(/([\\;,":])/g, '\\$1');
  const cardPart = (s) => s.trim().replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1');
  const query = (pairs) => {
    const set = pairs.filter((p) => p[1]).map((p) => `${p[0]}=${encodeURIComponent(p[1])}`);
    return set.length ? '?' + set.join('&') : '';
  };

  const content = {
    url: (f) => link(f.link),
    text: (f) => f.text.trim(),
    wifi(f) {
      if (!f.ssid.trim() || (f.security && !f.password)) return '';
      const secret = f.security ? `P:${wifiPart(f.password)};` : '';
      return `WIFI:T:${f.security || 'nopass'};S:${wifiPart(f.ssid.trim())};${secret};`;
    },
    vcard(f) {
      const name = f.name.trim() || f.company.trim();
      if (!name && !dial(f.phone) && !f.email.trim()) return '';
      const title = cardPart(name || dial(f.phone) || f.email);
      const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${title};;;;`, `FN:${title}`];
      if (f.company.trim()) lines.push(`ORG:${cardPart(f.company)}`);
      if (dial(f.phone)) lines.push(`TEL:${dial(f.phone)}`);
      if (f.email.trim()) lines.push(`EMAIL:${plain(f.email)}`);
      if (f.website.trim()) lines.push(`URL:${link(f.website) || f.website.trim()}`);
      if (f.address.trim()) lines.push(`ADR:;;${cardPart(f.address)};;;;`);
      if (f.birthday) lines.push(`BDAY:${f.birthday}`);
      return lines.concat('END:VCARD').join('\n');
    },
    maps(f) {
      const lat = degree(f.lat, 90);
      const lng = degree(f.lng, 180);
      if (!lat || !lng) return '';
      const place = f.place.trim().replace(/[()]/g, ' ');
      return `https://maps.google.com/?q=${lat},${lng}${place ? encodeURIComponent(`(${place})`) : ''}`;
    },
    email: (f) => (/.@./.test(f.to) ? `mailto:${plain(f.to)}${query([['subject', f.subject], ['body', f.body]])}` : ''),
    sms: (f) => (dial(f.number) ? `sms:${dial(f.number)}${query([['body', f.body]])}` : ''),
    phone: (f) => (dial(f.number) ? `tel:${dial(f.number)}` : ''),
  };

  const FIELDS = {
    url: { link: '' },
    text: { text: '' },
    wifi: { ssid: '', password: '', security: 'WPA' },
    vcard: { name: '', company: '', phone: '', email: '', website: '', address: '', birthday: '' },
    maps: { lat: '', lng: '', place: '' },
    email: { to: '', subject: '', body: '' },
    sms: { number: '', body: '' },
    phone: { number: '' },
  };

  const bare = (s) => s.replace(/\\n/gi, '\n').replace(/\\(.)/g, '$1');
  const decode = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };

  /* The form that a read code belongs to. What a form cannot hold in full stays plain text. */
  function parse(data) {
    const text = String(data || '').trim();
    const give = (type, fields) => ({ type, fields: Object.assign({}, FIELDS[type], fields) });
    let m;

    if (/^wifi:/i.test(text)) {
      const parts = {};
      text.slice(5).replace(/([a-z]+\d?):((?:\\.|[^;\\])*);/gi, (all, key, value) => { parts[key.toUpperCase()] = bare(value); });
      const known = Object.keys(parts).every((key) => 'TSPH'.includes(key)) && !/true/i.test(parts.H || '');
      const security = /WEP/i.test(parts.T) ? 'WEP' : /WPA|SAE/i.test(parts.T) ? 'WPA' : '';
      if (known && parts.S) return give('wifi', { ssid: parts.S, password: parts.P || '', security });
    } else if (/^begin:vcard/i.test(text)) {
      const lines = text.replace(/\r/g, '').split('\n').map((l) => l.match(/^([A-Z]+)(?:;[^:]*)?:(.*)$/i)).filter(Boolean);
      const all = (key) => lines.filter((l) => l[1].toUpperCase() === key).map((l) => l[2]);
      const one = (key) => bare(all(key)[0] || '');
      const known = lines.every((l) => /^(BEGIN|END|VERSION|N|FN|ORG|TEL|EMAIL|URL|ADR|BDAY)$/i.test(l[1]));
      if (known && all('TEL').length < 2 && all('EMAIL').length < 2) {
        const parts = (all('ADR')[0] || '').replace(/\\;/g, '\u0001').split(';')
          .map((s) => bare(s.replace(/\u0001/g, ';'))).filter(Boolean);
        return give('vcard', {
          name: one('FN') || bare((all('N')[0] || '').split(';').filter(Boolean).reverse().join(' ')),
          company: one('ORG'), phone: one('TEL'), email: one('EMAIL'), website: one('URL'), address: parts.join(', '),
          birthday: one('BDAY').replace(/^(\d{4})-?(\d\d)-?(\d\d).*$/, '$1-$2-$3'),
        });
      }
    } else if ((m = text.match(/^mailto:([^?]*)(?:\?(.*))?$/i))) {
      const q = {};
      (m[2] || '').split('&').forEach((p) => { const i = p.indexOf('='); if (i > 0) q[p.slice(0, i).toLowerCase()] = decode(p.slice(i + 1)); });
      return give('email', { to: decode(m[1]), subject: q.subject || '', body: q.body || '' });
    } else if ((m = text.match(/^sms:([^?]*)(?:\?(?:.*&)?body=([^&]*).*)?$/i))) {
      return give('sms', { number: decode(m[1]), body: decode(m[2] || '') });
    } else if ((m = text.match(/^smsto:([^:]*):?([\s\S]*)$/i))) {
      return give('sms', { number: m[1], body: m[2] });
    } else if ((m = text.match(/^tel:(.+)$/i))) {
      return give('phone', { number: decode(m[1]) });
    } else if ((m = text.match(/^(?:geo:|https?:\/\/(?:maps|www)\.google\.[a-z.]+\/(?:maps)?\/?\?q=)(-?[\d.]+),(-?[\d.]+)(?:(?:\(|%28)(.*?)(?:\)|%29)|&query=([^&]*))?$/i))) {
      return give('maps', { lat: m[1], lng: m[2], place: decode(m[3] || m[4] || '') });
    } else if (/^https?:\/\/\S+$/i.test(text)) {
      return give('url', { link: text });
    }
    return give('text', { text });
  }

  const sheet = (w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    return canvas;
  };

  const pen = (canvas, options) => {
    const c = canvas.getContext('2d', options);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    return c;
  };

  function outline(c, x, y, w, h, radius) {
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  const stops = (gradient, list) => {
    list.forEach((s) => gradient.addColorStop(s[0], s[1]));
    return gradient;
  };
  const slanted = (...list) => (c, w, h) => stops(c.createLinearGradient(0, 0, w, h), list);
  const upright = (...list) => (c, w, h) => stops(c.createLinearGradient(0, 0, 0, h), list);
  const glowing = (...list) => (c, w, h) => stops(c.createRadialGradient(w * 0.33, h * 0.26, 0, w / 2, h / 2, Math.max(w, h) * 0.72), list);

  /* Lengths are for a code 240 wide and grow with it.
     line: [width, colour, dashes]  shadow: [down, blur, colour]  inner: [inset, width, colour]
     ink: colour of the caption on a dark frame. */
  const FRAMES = {
    none: {},
    modern: { pad: 14, radius: 12, fill: '#fff', shadow: [8, 26, 'rgba(0,0,0,.16)'] },
    elegant: { pad: 14, radius: 10, fill: '#fff', line: [2, BRAND] },
    classic: { pad: 12, radius: 4, fill: '#fff', line: [6, '#1f2937'] },
    rounded: { pad: 18, radius: 28, fill: BRAND, ink: '#fff' },
    shadow: { pad: 14, radius: 12, fill: '#fff', shadow: [16, 38, 'rgba(0,0,0,.34)'] },
    soft: { pad: 16, radius: 18, fill: '#ecfdf5', line: [1, '#a7f3d0'] },
    paper: { pad: 16, radius: 6, fill: '#faf7f2', line: [1, '#e7e0d5'], shadow: [6, 18, 'rgba(28,25,23,.12)'] },
    gold: { pad: 16, radius: 12, fill: '#f8e7b0', line: [2, '#b45309'] },
    rose: { pad: 16, radius: 14, fill: '#fff1f2', line: [1.5, '#fda4af'] },
    neon: { pad: 15, radius: 12, fill: '#0b1220', line: [1.5, '#67e8f9'], shadow: [0, 16, 'rgba(34,211,238,.4)'], ink: '#cffafe' },
    cosmic: { pad: 18, radius: 14, fill: '#111827', line: [1, '#475569'], ink: '#e2e8f0' },
    gradient: { pad: 18, radius: 16, fill: slanted([0, '#99f6e4'], [0.45, '#a5f3fc'], [1, '#c4b5fd']) },
    polaroid: { pad: 12, radius: 4, foot: 30, fill: '#fff', line: [1, '#e5e7eb'], shadow: [10, 26, 'rgba(0,0,0,.2)'] },
    ticket: { pad: 14, radius: 10, fill: '#fffbeb', line: [1.5, '#d97706', [6, 4]], shadow: [6, 18, 'rgba(180,83,9,.16)'] },
    glass: { pad: 16, radius: 18, fill: slanted([0, '#f0fdfa'], [1, '#ccfbf1']), line: [1, 'rgba(15,118,110,.3)'], sheen: true },
    marble: { pad: 16, radius: 14, fill: slanted([0, '#f8fafc'], [0.35, '#e2e8f0'], [0.6, '#f1f5f9'], [1, '#cbd5e1']), line: [1, '#94a3b8'], veins: true },
    film: { pad: 13, side: 15, radius: 6, fill: '#111827', line: [2, '#0f172a'], holes: true, ink: '#f8fafc' },
    badge: { round: true, fill: glowing([0, '#b03a50'], [1, '#5a0f1d']), line: [3, '#3d0a14'], ink: '#fff' },
    corner: { pad: 18, radius: 8, fill: '#fff', corners: BRAND },
    mesh: { pad: 16, radius: 14, fill: '#fff', line: [2, BRAND, [0, 5]], ring: [6, 'rgba(143,29,49,.1)'] },
    ink: { pad: 16, radius: 16, fill: glowing([0, '#1e293b'], [1, '#020617']), line: [1, '#334155'], ink: '#cbd5e1' },
    aurora: { pad: 18, radius: 18, fill: slanted([0, '#042f2e'], [0.35, '#0f766e'], [0.7, '#7c3aed'], [1, '#db2777']), ink: '#fff' },
    stamp: { pad: 16, radius: 8, fill: '#fff', line: [3, '#be123c', [8, 5]], inner: [6, 1, '#fda4af'] },
    metal: { pad: 16, radius: 12, fill: upright([0, '#f8fafc'], [0.45, '#94a3b8'], [0.7, '#e2e8f0'], [1, '#64748b']), line: [1, '#475569'], ink: '#0f172a', light: true },
    folio: { pad: 16, radius: 10, fill: '#fff', line: [1, BRAND], inner: [5, 2, '#e9c3ca'] },
    hologram: { pad: 16, radius: 16, fill: '#0b1220', line: [3, slanted([0, '#67e8f9'], [0.3, '#a78bfa'], [0.55, '#fb7185'], [0.8, '#fbbf24'], [1, '#67e8f9'])], ink: '#e2e8f0' },
  };

  const paint = (c, colour, w, h) => (typeof colour === 'function' ? colour(c, w, h) : colour);

  function matrix(text, level) {
    qrcode.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));
    const code = qrcode(0, level);
    code.addData(text);
    code.make();
    return code;
  }

  function code(o, width, margin) {
    const grid = matrix(o.text, o.logo ? 'H' : 'M');
    const n = grid.getModuleCount();
    const cell = Math.max(2, Math.round(width / (n + margin * 2)));
    const canvas = sheet(cell * (n + margin * 2), cell * (n + margin * 2));
    const c = pen(canvas);
    c.fillStyle = o.light;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = o.dark;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (grid.isDark(y, x)) c.fillRect((x + margin) * cell, (y + margin) * cell, cell, cell);
      }
    }
    if (o.logo) placeLogo(c, canvas.width, o);
    return canvas;
  }

  function placeLogo(c, width, o) {
    const size = Math.round(width * Math.min(32, Math.max(14, o.logoSize)) / 100);
    const at = Math.round((width - size) / 2);
    const corner = { circle: size / 2, square: size * 0.06 }[o.logoShape] || size * 0.16;
    const fit = Math.min(size / o.logo.width, size / o.logo.height);
    const w = o.logo.width * fit;
    const h = o.logo.height * fit;
    const draw = () => c.drawImage(o.logo, at + (size - w) / 2, at + (size - h) / 2, w, h);
    c.save();
    outline(c, at - 2, at - 2, size + 4, size + 4, corner + 2);
    c.clip();
    c.shadowColor = o.light;
    c.shadowBlur = Math.max(5, size * 0.09);
    draw();
    draw();
    c.shadowColor = 'transparent';
    draw();
    c.restore();
  }

  function writeCaption(c, text, x, y, most, size, colour) {
    let px = size;
    const font = () => { c.font = `700 ${px}px ${FONT}`; };
    font();
    while (px > size * 0.55 && c.measureText(text).width > most) { px *= 0.94; font(); }
    let shown = text;
    while (shown.length > 1 && c.measureText(shown).width > most) shown = shown.slice(0, -2).trim() + '…';
    c.direction = /[\u0600-\u06ff]/.test(text) ? 'rtl' : 'ltr';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = colour;
    c.fillText(shown, x, y);
  }

  function framed(o, width) {
    const f = FRAMES[o.frame] || FRAMES.none;
    const plainFrame = !f.fill;
    const core = code(o, width, plainFrame || (f.ink && !f.light) ? 4 : 2);
    const k = core.width / 240;
    const caption = (o.caption || '').trim();
    const line = f.line ? f.line[0] * k : 0;
    const pad = (f.round ? 52 : f.pad || 0) * k + line;
    const side = (f.side || 0) * k;
    const foot = f.round ? 0 : Math.max(caption ? (plainFrame ? 30 : 26) * k : 0, (f.foot || 0) * k);
    const w = core.width + (pad + side) * 2;
    const h = core.height + pad * 2 + foot;
    const room = Math.ceil(Math.max(f.shadow ? (f.shadow[0] + f.shadow[1] * 0.6) * k : 0, f.ring ? f.ring[0] * k : 0));
    const radius = f.round ? w / 2 : (f.radius || 0) * k;
    const canvas = sheet(w + room * 2, h + room * 2);
    const c = pen(canvas);
    c.translate(room, room);

    if (f.ring) {
      outline(c, -f.ring[0] * k / 2, -f.ring[0] * k / 2, w + f.ring[0] * k, h + f.ring[0] * k, radius + f.ring[0] * k / 2);
      c.lineWidth = f.ring[0] * k;
      c.strokeStyle = f.ring[1];
      c.stroke();
    }
    c.save();
    if (f.shadow) {
      c.shadowOffsetY = f.shadow[0] * k;
      c.shadowBlur = f.shadow[1] * k;
      c.shadowColor = f.shadow[2];
    }
    outline(c, 0, 0, w, h, radius);
    c.fillStyle = plainFrame ? o.light : paint(c, f.fill, w, h);
    c.fill();
    c.restore();

    c.save();
    outline(c, 0, 0, w, h, radius);
    c.clip();
    if (f.sheen) {
      c.fillStyle = 'rgba(255,255,255,.4)';
      c.fillRect(0, 0, w, h * 0.45);
    }
    if (f.veins) {
      c.strokeStyle = 'rgba(148,163,184,.45)';
      c.lineWidth = 0.8 * k;
      for (let i = 0; i < 7; i++) {
        c.beginPath();
        c.moveTo(w * (0.05 + i * 0.12), 0);
        c.bezierCurveTo(w * 0.3, h * (0.2 + i * 0.08), w * 0.7, h * (0.4 + i * 0.05), w, h * (0.15 + i * 0.1));
        c.stroke();
      }
    }
    if (f.holes) {
      c.fillStyle = '#f8fafc';
      const count = Math.floor((h - 10 * k) / (13 * k));
      const step = (h - 10 * k) / count;
      for (let i = 0; i < count; i++) {
        const y = 5 * k + i * step + (step - 7 * k) / 2;
        [4 * k, w - 13 * k].forEach((x) => { outline(c, x, y, 9 * k, 7 * k, 1.5 * k); c.fill(); });
      }
    }
    c.restore();

    if (f.line) {
      outline(c, line / 2, line / 2, w - line, h - line, radius - line / 2);
      c.lineWidth = line;
      c.strokeStyle = paint(c, f.line[1], w, h);
      if (f.line[2]) {
        c.lineCap = f.line[2][0] ? 'butt' : 'round';
        c.setLineDash(f.line[2].map((d) => d * k));
      }
      c.stroke();
      c.setLineDash([]);
      c.lineCap = 'butt';
    }
    if (f.inner) {
      const gap = f.inner[0] * k;
      outline(c, gap, gap, w - gap * 2, h - gap * 2, Math.max(0, radius - gap));
      c.lineWidth = f.inner[1] * k;
      c.strokeStyle = f.inner[2];
      c.stroke();
    }
    if (f.corners) {
      const at = 7 * k;
      const reach = 24 * k;
      c.lineWidth = 3 * k;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = f.corners;
      [[at, at, 1, 1], [w - at, at, -1, 1], [at, h - at, 1, -1], [w - at, h - at, -1, -1]].forEach((p) => {
        c.beginPath();
        c.moveTo(p[0], p[1] + reach * p[3]);
        c.lineTo(p[0], p[1]);
        c.lineTo(p[0] + reach * p[2], p[1]);
        c.stroke();
      });
    }

    c.save();
    if (f.ink) {
      outline(c, pad + side, pad, core.width, core.height, 6 * k);
      c.clip();
    }
    c.drawImage(core, pad + side, pad);
    c.restore();

    if (caption) {
      const y = f.round ? pad + core.height + 21 * k : pad + core.height + (plainFrame ? foot * 0.32 : (foot + pad) / 2);
      writeCaption(c, caption, w / 2, y, f.round ? 160 * k : w - 20 * k - side * 2, 15 * k, f.ink || (plainFrame ? o.dark : '#374151'));
    }
    return canvas;
  }

  /* The caption is measured, so its font has to be there first. */
  async function picture(o, width) {
    if ((o.caption || '').trim() && document.fonts && document.fonts.load) {
      const names = ['Poppins', '"Noto Sans Arabic"'].map((name) => document.fonts.load(`700 20px ${name}`, o.caption));
      await Promise.race([Promise.all(names).catch(() => {}), new Promise((go) => setTimeout(go, 1500))]);
    }
    return framed(o, width);
  }

  function svg(o) {
    const grid = matrix(o.text, o.logo ? 'H' : 'M');
    const n = grid.getModuleCount();
    const margin = 4;
    const all = n + margin * 2;
    let path = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let run = 0;
        while (x + run < n && grid.isDark(y, x + run)) run++;
        if (run) path += `M${x + margin} ${y + margin}h${run}v1h-${run}z`;
        x += run;
      }
    }
    let image = '';
    if (o.logo) {
      const core = code(o, 1400, margin);
      const part = Math.ceil(core.width * (o.logoSize / 100 + 0.01));
      const crop = sheet(part, part);
      pen(crop).drawImage(core, (part - core.width) / 2, (part - core.width) / 2);
      const size = all * part / core.width;
      image = `<image x="${(all - size) / 2}" y="${(all - size) / 2}" width="${size}" height="${size}" href="${crop.toDataURL('image/png')}"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${all} ${all}" width="${all * 32}" height="${all * 32}">`
      + `<rect width="${all}" height="${all}" fill="${o.light}"/><path fill="${o.dark}" shape-rendering="crispEdges" d="${path}"/>${image}</svg>`;
  }

  /* Phone photos are larger than a canvas may be on an iPhone, so every image is made smaller first. */
  function shrink(source, w, h, most, background, into) {
    const k = Math.min(1, most / Math.max(w, h));
    const canvas = into || sheet(1, 1);
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const c = pen(canvas, { willReadFrequently: true });
    if (background) {
      c.fillStyle = background;
      c.fillRect(0, 0, canvas.width, canvas.height);
    }
    c.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function read(canvas) {
    const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    const hit = jsQR(image.data, image.width, image.height);
    return hit ? hit.data : '';
  }

  function scan(source, w, h) {
    for (const most of [900, 1500, 2400]) {
      const text = read(shrink(source, w, h, most, '#fff'));
      if (text || Math.max(w, h) <= most) return text;
    }
    return '';
  }

  /* White that touches the edge of a logo becomes transparent; white inside it stays. */
  function cleanLogo(source, w, h) {
    const canvas = shrink(source, w, h, 640);
    const c = canvas.getContext('2d');
    const image = c.getImageData(0, 0, canvas.width, canvas.height);
    const d = image.data;
    const W = canvas.width;
    const H = canvas.height;
    const seen = new Uint8Array(W * H);
    const next = [];
    const visit = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H || seen[y * W + x]) return;
      const i = (y * W + x) * 4;
      const high = Math.max(d[i], d[i + 1], d[i + 2]);
      const low = Math.min(d[i], d[i + 1], d[i + 2]);
      if (d[i + 3] >= 10 && !(high >= 248 && high - low <= 14)) return;
      seen[y * W + x] = 1;
      next.push(y * W + x);
    };
    for (let x = 0; x < W; x++) { visit(x, 0); visit(x, H - 1); }
    for (let y = 0; y < H; y++) { visit(0, y); visit(W - 1, y); }
    while (next.length) {
      const p = next.pop();
      const x = p % W;
      const y = (p - x) / W;
      d[p * 4 + 3] = 0;
      visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1);
    }
    c.putImageData(image, 0, 0);
    return canvas;
  }

  const light = (hex) => {
    const part = (i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
  };
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

  return { FIELDS, FRAMES, content, parse, dial, code, picture, svg, scan, read, shrink, cleanLogo, light, contrast };
})();

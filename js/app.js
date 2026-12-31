(() => {
  if (!window.Vue || !window.qrcode || !window.jsQR) {
    document.getElementById('boot').hidden = false;
    return;
  }
  const { createApp, ref, shallowRef, reactive, computed, watch, onMounted, nextTick } = Vue;

  const LANGS = [
    { id: 'ku', tag: 'ckb', dir: 'rtl', short: 'KU', name: 'کوردی' },
    { id: 'ar', tag: 'ar', dir: 'rtl', short: 'AR', name: 'العربية' },
    { id: 'en', tag: 'en', dir: 'ltr', short: 'EN', name: 'English' },
  ];
  const SCHEMES = [
    ['classic', '#000000', '#ffffff'], ['maroon', '#6d1020', '#fff5f6'], ['teal', '#134e4a', '#f0fdfa'], ['ocean', '#0c4a6e', '#e0f2fe'],
    ['forest', '#14532d', '#f0fdf4'], ['slate', '#1e293b', '#f8fafc'], ['fire', '#7f1d1d', '#fff7ed'], ['night', '#111827', '#f3f4f6'],
    ['gold', '#78350f', '#fffbeb'], ['rose', '#881337', '#fff1f2'], ['indigo', '#312e81', '#eef2ff'], ['cyber', '#155e75', '#cffafe'],
    ['mono', '#374151', '#f9fafb'],
  ].map(([id, dark, light]) => ({ id, dark, light }));
  const TEMPLATES = [
    { id: 'business', type: 'url', fields: { link: 'https://example.com' } },
    { id: 'wifi', type: 'wifi', fields: { ssid: 'HomeWiFi', security: 'WPA' } },
    { id: 'contact', type: 'vcard', fields: { phone: '+964 ' } },
    { id: 'restaurant', type: 'url', fields: { link: 'https://example.com/menu' } },
    { id: 'event', type: 'url', fields: { link: 'https://example.com/event' } },
    { id: 'social', type: 'url', fields: { link: 'https://linktr.ee/' } },
    { id: 'location', type: 'maps', fields: { lat: '36.1901', lng: '44.0091' } },
    { id: 'email', type: 'email', fields: { to: 'info@example.com' } },
  ];
  const DESIGN = { frame: 'modern', dark: '#000000', light: '#ffffff', caption: '', size: 220, logoSize: 24, logoShape: 'rounded' };
  const HEIC = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
  const HEIC_HASH = 'sha256-CWPPpQ6eHn5q+SmkCoHj6Jimc/EnDq+mkX3RN+SWgWQ=';

  const load = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
  const store = (key, value) => { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } };
  const copyOf = (o) => JSON.parse(JSON.stringify(o));

  /* Entries of the first version hold the content of the code only. */
  function loadHistory() {
    let list = [];
    try { list = JSON.parse(load('qr_h2') || load('qr_h') || '[]'); } catch (e) { list = []; }
    return (Array.isArray(list) ? list : []).filter((h) => h && h.data).slice(0, 40).map((h, i) => {
      if (h.id && h.fields) return h;
      const day = new Date(`${h.dateKey || ''}T12:00:00`).getTime();
      return Object.assign({ id: i + 1, at: day || 0, dark: h.dark, light: h.light, thumb: h.thumb || '', data: h.data }, QR.parse(h.data));
    });
  }

  const isHeic = (file) => /^image\/hei[cf]/i.test(file.type) || /\.hei[cf]s?$/i.test(file.name || '');
  const isImage = (file) => /^image\//i.test(file.type) || /\.(png|jpe?g|jfif|gif|webp|svg|bmp|tiff?|avif|ico|hei[cf]s?)$/i.test(file.name || '');

  function imageFrom(url) {
    return new Promise((ok, fail) => {
      const image = new Image();
      image.onload = () => ok(image);
      image.onerror = fail;
      image.src = url;
    });
  }

  function heicReader() {
    if (window.heic2any) return Promise.resolve(window.heic2any);
    return new Promise((ok, fail) => {
      const script = document.createElement('script');
      script.src = HEIC;
      script.integrity = HEIC_HASH;
      script.crossOrigin = 'anonymous';
      script.onload = () => ok(window.heic2any);
      script.onerror = fail;
      document.head.appendChild(script);
    });
  }

  async function openImage(file, beforeHeic) {
    if (window.createImageBitmap && !/svg/i.test(file.type)) {
      try {
        const bitmap = await createImageBitmap(file);
        return { image: bitmap, w: bitmap.width, h: bitmap.height };
      } catch (e) { /* the browser cannot decode it this way */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const image = await imageFrom(url);
      let w = image.naturalWidth || 512;
      let h = image.naturalHeight || 512;
      if (/svg/i.test(file.type)) {
        const k = 640 / Math.max(w, h);
        w *= k;
        h *= k;
      }
      return { image, w, h };
    } catch (e) {
      if (!isHeic(file)) throw e;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
    beforeHeic();
    const convert = await heicReader();
    const png = await convert({ blob: file, toType: 'image/png' });
    return openImage(Array.isArray(png) ? png[0] : png, beforeHeic);
  }

  const toBlob = (canvas, mime) => new Promise((ok, fail) => {
    canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error('no picture'))), mime, 0.95);
  });

  createApp({
    setup() {
      const root = document.documentElement;
      const lang = ref((LANGS.find((l) => l.tag === root.lang) || LANGS[0]).id);
      const theme = ref(root.getAttribute('data-theme'));
      const t = computed(() => TEXTS[lang.value]);
      const num = (n) => (lang.value === 'en' ? String(n) : String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]));
      const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => values[key]);

      function setLang(id) {
        const next = LANGS.find((l) => l.id === id);
        lang.value = id;
        root.lang = next.tag;
        root.dir = next.dir;
        store('qr_lang', id);
      }
      function setTheme(id) {
        theme.value = id;
        root.setAttribute('data-theme', id);
        document.querySelector('meta[name="theme-color"]').content = id === 'light' ? '#ffffff' : '#0e080a';
        store('qr_theme', id);
      }

      const toast = ref('');
      let toastTimer = 0;
      function say(key, values) {
        clearTimeout(toastTimer);
        toast.value = fill(t.value.say[key], values || {});
        toastTimer = setTimeout(() => { toast.value = ''; }, 3200);
      }

      const wanted = (location.search.match(/[?&]view=(\w+)/) || [])[1];
      const view = ref(TEXTS.ku.views[wanted] ? wanted : 'create');
      const type = ref('url');
      const form = reactive(copyOf(QR.FIELDS));
      const design = reactive(copyOf(DESIGN));
      const logo = shallowRef(null);
      const logoView = ref('');
      const payload = computed(() => QR.content[type.value](form[type.value]));
      const showPassword = ref(false);
      const dragging = ref(false);
      const allFrames = ref(false);
      const moreOpen = ref(false);
      const editor = ref(null);
      const previewBox = ref(null);

      const linkBad = computed(() => !!form.url.link.trim() && !payload.value);
      const passwordMissing = computed(() => !!form.wifi.ssid.trim() && !!form.wifi.security && !form.wifi.password);

      const options = () => Object.assign({ text: payload.value, logo: logo.value }, design);

      /* Preview */
      const shown = ref('');
      const problem = ref('');
      const verdict = ref('good');
      const contrast = computed(() => QR.contrast(design.dark, design.light));
      let turn = 0;
      let wait = 0;
      let idle = 0;

      function judge(canvas, o) {
        if (QR.read(QR.shrink(canvas, canvas.width, canvas.height, 1200, '#fff')) !== o.text) return 'unreadable';
        if (QR.light(o.dark) > QR.light(o.light)) return 'inverted';
        return contrast.value < 4.5 ? 'weak' : 'good';
      }

      async function render() {
        clearTimeout(wait);
        clearTimeout(idle);
        const mine = ++turn;
        problem.value = '';
        if (!payload.value) {
          shown.value = '';
          return;
        }
        const o = options();
        const bytes = new TextEncoder().encode(o.text).length;
        try {
          const canvas = await QR.picture(o, bytes > 300 ? 1000 : 640);
          if (mine !== turn) return;
          verdict.value = judge(canvas, o);
          shown.value = canvas.toDataURL('image/png');
          idle = setTimeout(() => { if (o.text !== opened) remember(false); }, 1500);
        } catch (e) {
          if (mine !== turn) return;
          shown.value = '';
          problem.value = bytes > 1000 ? 'tooLong' : 'failed';
        }
      }
      watch([payload, logo, design], () => {
        clearTimeout(wait);
        wait = setTimeout(render, 140);
      }, { deep: true });

      /* History: while somebody is typing, the same entry is updated */
      const history = ref(loadHistory());
      const made = ref(Math.max(Number(load('qr_made')) || 0, history.value.length));
      const today = computed(() => {
        const day = new Date().toDateString();
        return history.value.filter((h) => new Date(h.at).toDateString() === day).length;
      });
      let draft = 0;
      let opened = '';

      function remember(done) {
        if (!payload.value) return;
        const { frame, dark, light, caption } = design;
        const entry = {
          id: draft || Date.now(), type: type.value, fields: copyOf(form[type.value]), data: payload.value, at: Date.now(),
          frame, dark, light, caption, thumb: QR.code(Object.assign(options(), { logo: null }), 90, 1).toDataURL('image/png'),
        };
        const rest = history.value.filter((h) => h.id !== entry.id && h.data !== entry.data);
        if (rest.length === history.value.length) {
          made.value += 1;
          store('qr_made', made.value);
        }
        draft = done ? 0 : entry.id;
        saveHistory([entry].concat(rest).slice(0, 40));
      }
      function saveHistory(list) {
        history.value = list;
        if (!store('qr_h2', JSON.stringify(list))) store('qr_h2', JSON.stringify(list.slice(0, 15)));
      }
      const label = (h) => ({
        url: h.fields.link, text: h.fields.text, wifi: h.fields.ssid, vcard: h.fields.name || h.fields.company || h.fields.phone,
        maps: h.fields.place || `${h.fields.lat}, ${h.fields.lng}`, email: h.fields.to, sms: h.fields.number, phone: h.fields.number,
      }[h.type] || h.data);
      const dateOf = (h) => {
        const d = new Date(h.at);
        return h.at ? num(`${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`) : '';
      };
      function openEntry(h) {
        Object.assign(form[h.type], QR.FIELDS[h.type], h.fields);
        Object.assign(design, { dark: h.dark || DESIGN.dark, light: h.light || DESIGN.light, frame: h.frame || design.frame, caption: h.caption || '' });
        pick(h.type);
        opened = h.data;
        view.value = 'create';
        say('loaded');
      }
      const removeEntry = (h) => saveHistory(history.value.filter((other) => other !== h));

      /* Form */
      function pick(id) {
        type.value = id;
        draft = 0;
        opened = '';
      }
      const focusFirst = () => nextTick(() => {
        const field = editor.value && editor.value.querySelector('.fields input, .fields textarea');
        if (field) field.focus();
      });
      async function paste() {
        try {
          form.url.link = (await navigator.clipboard.readText()).trim();
          say('pasted');
        } catch (e) {
          say('clipboardBlocked');
        }
      }
      function startWith(prefix) {
        const rest = form.url.link.trim().replace(/^https?:\/\//i, '').replace(/^(wa|t)\.me\/?/i, '');
        form.url.link = prefix + rest;
        focusFirst();
      }
      function splitPair() {
        const pair = QR.plain(form.maps.lat).match(/^(-?\d+(?:\.\d+)?)\s*[,،]\s*(-?\d+(?:\.\d+)?)$/);
        if (pair) Object.assign(form.maps, { lat: pair[1], lng: pair[2] });
      }
      function locate() {
        if (!navigator.geolocation) {
          say('noGps');
          return;
        }
        navigator.geolocation.getCurrentPosition((p) => {
          form.maps.lat = p.coords.latitude.toFixed(6);
          form.maps.lng = p.coords.longitude.toFixed(6);
          say('located');
        }, () => say('notLocated'), { timeout: 15000 });
      }
      function applyTemplate(item) {
        const words = t.value.templates[item.id];
        Object.assign(form[item.type], QR.FIELDS[item.type], item.fields, words.fields);
        design.caption = words.caption;
        pick(item.type);
        view.value = 'create';
        say('template', { name: words.name });
      }
      function ready() {
        if (payload.value) return true;
        view.value = 'create';
        say('needData');
        focusFirst();
        return false;
      }
      async function create() {
        if (!ready()) return;
        await render();
        if (!shown.value) return;
        remember(true);
        toPreview(true);
      }
      function toPreview(smallOnly) {
        if (smallOnly && !matchMedia('(max-width: 899px)').matches) return;
        if (document.activeElement) document.activeElement.blur();
        nextTick(() => previewBox.value.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }

      /* Design */
      const scheme = computed(() => {
        const hit = SCHEMES.find((s) => s.dark === design.dark.toLowerCase() && s.light === design.light.toLowerCase());
        return hit ? hit.id : '';
      });
      const frameIds = Object.keys(QR.FRAMES);
      const frames = computed(() => {
        const first = frameIds.slice(0, 8);
        return allFrames.value || first.includes(design.frame) ? (allFrames.value ? frameIds : first) : first.slice(0, 7).concat(design.frame);
      });
      const thumbs = reactive({});
      function useScheme(s) {
        design.dark = s.dark;
        design.light = s.light;
      }
      function swap() {
        useScheme({ dark: design.light, light: design.dark });
      }
      function invert() {
        const flip = (hex) => '#' + (0xffffff - parseInt(hex.slice(1), 16)).toString(16).padStart(6, '0');
        useScheme({ dark: flip(design.dark), light: flip(design.light) });
      }
      function reset() {
        Object.assign(design, DESIGN);
        logo.value = null;
        logoView.value = '';
        say('reset');
      }
      async function takeLogo(file) {
        dragging.value = false;
        if (!file) return;
        if (!isImage(file)) {
          say('onlyImages');
          return;
        }
        if (file.size > 30 * 1024 * 1024) {
          say('tooBig');
          return;
        }
        try {
          const { image, w, h } = await openImage(file, () => say('converting'));
          logo.value = QR.cleanLogo(image, w, h);
          logoView.value = logo.value.toDataURL('image/png');
          say('logoAdded');
        } catch (e) {
          say(isHeic(file) ? 'heicFailed' : 'imageFailed');
        }
      }
      function pickLogo(event) {
        takeLogo(event.target.files[0]);
        event.target.value = '';
      }
      function dropLogo() {
        logo.value = null;
        logoView.value = '';
        say('logoGone');
      }

      /* Out of the page */
      const full = () => QR.picture(options(), design.size * 6);
      const fileName = () => {
        const d = new Date();
        const two = (n) => String(n).padStart(2, '0');
        return `qr-${type.value}-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
      };
      function hand(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
      async function download(kind) {
        if (!ready()) return;
        try {
          if (kind === 'svg') {
            hand(new Blob([QR.svg(options())], { type: 'image/svg+xml' }), `${fileName()}.svg`);
          } else {
            const canvas = await full();
            const flat = kind === 'jpg' ? QR.shrink(canvas, canvas.width, canvas.height, Infinity, '#fff') : canvas;
            hand(await toBlob(flat, kind === 'jpg' ? 'image/jpeg' : 'image/png'), `${fileName()}.${kind}`);
          }
          remember(true);
          say('saved', { name: kind.toUpperCase() });
        } catch (e) {
          say('saveFailed');
        }
      }
      async function copyText(text, message) {
        try {
          await navigator.clipboard.writeText(text);
          say(message);
        } catch (e) {
          say('copyFailed');
        }
      }
      function copyContent() {
        if (ready()) copyText(payload.value, 'contentCopied');
      }
      async function copyImage() {
        if (!ready()) return;
        try {
          /* Safari needs the promise here; after an await it refuses. */
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': full().then((c) => toBlob(c, 'image/png')) })]);
          remember(true);
          say('imageCopied');
        } catch (e) {
          say('copyFailed');
        }
      }
      function words() {
        const f = form[type.value];
        const lines = {
          wifi: [`Wi-Fi: ${f.ssid}`, f.security && `${t.value.password}: ${f.password}`],
          vcard: [f.name, f.company, f.phone && QR.dial(f.phone), f.email, f.website, f.address],
          email: [f.to, f.subject, f.body],
          sms: [f.number && QR.dial(f.number), f.body],
          phone: [f.number && QR.dial(f.number)],
        }[type.value];
        return lines ? lines.filter(Boolean).join('\n') : payload.value;
      }
      function shareTo(app) {
        if (!ready()) return;
        const text = encodeURIComponent(words());
        const address = { whatsapp: `https://wa.me/?text=${text}`, telegram: `https://t.me/share/url?url=${text}`, x: `https://x.com/intent/post?text=${text}` }[app];
        window.open(address, '_blank', 'noopener');
        remember(true);
      }
      async function share() {
        if (!ready()) return;
        try {
          if (navigator.canShare) {
            const file = new File([await toBlob(await full(), 'image/png')], `${fileName()}.png`, { type: 'image/png' });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({ files: [file] });
              remember(true);
              return;
            }
          }
          if (navigator.share) {
            await navigator.share({ text: words() });
            return;
          }
        } catch (e) {
          if (e.name === 'AbortError') return;
        }
        copyContent();
      }

      /* Scan */
      const result = ref('');
      const camera = ref('');
      const video = ref(null);
      const frameCanvas = document.createElement('canvas');
      const resultLink = computed(() => (/^https?:\/\//i.test(result.value) ? result.value : ''));
      let stream = null;
      let cameraTimer = 0;

      const stop = (s) => s && s.getTracks().forEach((track) => track.stop());
      function closeCamera() {
        clearTimeout(cameraTimer);
        camera.value = '';
        stop(stream);
        stream = null;
      }
      async function openCamera() {
        camera.value = 'opening';
        result.value = '';
        try {
          const got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
          if (!camera.value) {
            stop(got);
            return;
          }
          stream = got;
          video.value.srcObject = got;
          await video.value.play();
          camera.value = 'on';
          look();
        } catch (e) {
          if (!camera.value) return;
          closeCamera();
          say('cameraFailed');
        }
      }
      function look() {
        const v = video.value;
        if (camera.value !== 'on' || !v) return;
        const text = v.videoWidth ? QR.read(QR.shrink(v, v.videoWidth, v.videoHeight, 800, '#fff', frameCanvas)) : '';
        if (text) {
          result.value = text;
          closeCamera();
          say('found');
        } else {
          cameraTimer = setTimeout(look, 160);
        }
      }
      async function scanImage(event) {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        if (!isImage(file)) {
          say('onlyImages');
          return;
        }
        try {
          const { image, w, h } = await openImage(file, () => say('converting'));
          result.value = QR.scan(image, w, h);
          say(result.value ? 'found' : 'notFound');
        } catch (e) {
          say(isHeic(file) ? 'heicFailed' : 'imageFailed');
        }
      }
      function useResult() {
        const { type: kind, fields } = QR.parse(result.value);
        Object.assign(form[kind], fields);
        pick(kind);
        view.value = 'create';
        say('used');
      }
      function open(id) {
        view.value = id;
        window.scrollTo(0, 0);
      }

      /* Install */
      const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const installable = ref(!standalone && (ios || !!window.installEvent));
      const banner = ref(!load('qr_banner'));
      window.addEventListener('beforeinstallprompt', () => { installable.value = !standalone; });
      window.addEventListener('appinstalled', () => {
        installable.value = false;
        say('installed');
      });
      function closeBanner() {
        banner.value = false;
        store('qr_banner', 'closed');
      }
      async function install() {
        const event = window.installEvent;
        if (event) {
          window.installEvent = null;
          event.prompt();
          const answer = await event.userChoice;
          if (answer.outcome === 'accepted') installable.value = false;
        } else if (ios) {
          banner.value = true;
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          say('installMenu');
        }
      }

      onMounted(async () => {
        window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && camera.value) closeCamera(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden && camera.value) closeCamera(); });
        if (view.value === 'create' && matchMedia('(pointer: fine)').matches) focusFirst();
        for (const id of frameIds) {
          const small = { text: 'https://biio.dev', frame: id, dark: '#1f2937', light: '#ffffff', caption: '' };
          thumbs[id] = (await QR.picture(small, 120)).toDataURL('image/png');
        }
      });

      return {
        t, lang, langs: LANGS, setLang, theme, setTheme, num, fill, toast, view, open, views: ['create', 'templates', 'history', 'scan'],
        types: Object.keys(QR.FIELDS), type, pick, form, payload, showPassword, linkBad, passwordMissing, paste, startWith, splitPair, locate, create,
        design, logoView, dragging, pickLogo, takeLogo, dropLogo, frames, frameIds, allFrames, thumbs, schemes: SCHEMES, scheme, useScheme, swap, invert, reset, moreOpen,
        shown, problem, verdict, contrast, download, copyImage, copyContent, shareTo, share, toPreview, editor, previewBox,
        templates: TEMPLATES, applyTemplate, history, made, today, label, dateOf, openEntry, removeEntry, saveHistory,
        result, resultLink, camera, video, openCamera, closeCamera, scanImage, useResult, copyText,
        installable, banner, closeBanner, install, ios,
      };
    },
  }).mount('#app');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then((registration) => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) registration.update().catch(() => {}); });
    }).catch(() => {});
  }
})();

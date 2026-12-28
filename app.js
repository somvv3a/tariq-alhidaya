/* طريق الهداية — تطبيق ويب بسيط: بيانات ثابتة في data.json، والقرآن من api.quran.com */
(() => {
'use strict';

const API = 'https://api.quran.com/api/v4';
const PAGES = 604;
const TAFSIR_ID = 94;              // تفسير البغوي (عربي)
const RECITERS = [
  { folder: 'Alafasy_128kbps', name: 'مشاري العفاسي' },
  { folder: 'Abdul_Basit_Murattal_192kbps', name: 'عبد الباسط عبد الصمد' },
  { folder: 'Husary_128kbps', name: 'محمود خليل الحصري' },
  { folder: 'Minshawy_Murattal_128kbps', name: 'محمد صديق المنشاوي' }
];

const view = document.getElementById('view');
const sheet = document.getElementById('sheet');
const sheetTitle = document.getElementById('sheetTitle');
const sheetContent = document.getElementById('sheetContent');
const tabs = Array.from(document.querySelectorAll('.tabs a'));

const state = { data: null, geo: null, binaa: null, chapters: null, audio: null, queue: [], qi: 0, currentPage: 1 };
const pageCache = new Map();

/* ---------- تخزين ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('th.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('th.' + k, JSON.stringify(v)); } catch (e) {} }
};

/* ---------- أدوات ---------- */
const AR = '٠١٢٣٤٥٦٧٨٩';
const arNum = n => String(n).replace(/[0-9]/g, d => AR[+d]);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayCairo = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const stripTags = s => { const t = document.createElement('div'); t.innerHTML = String(s || ''); return t.textContent || ''; };
const cleanGrade = g => {
  g = String(g || '').trim();
  const m = g.match(/\[([^\]]+)\]/);
  if (m) return m[1];
  return g.length > 42 ? g.slice(0, 42) + '…' : g;
};

/* ---------- الوضع الليلي ---------- */
const themeBtn = document.getElementById('themeBtn');
function applyTheme(mode) {
  document.documentElement.setAttribute('data-theme', mode === 'night' ? 'night' : 'day');
  themeBtn.setAttribute('aria-pressed', mode === 'night' ? 'true' : 'false');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', mode === 'night' ? '#0F1714' : '#F3F1E7');
  store.set('theme', mode);
}
themeBtn.addEventListener('click', () => {
  applyTheme(document.documentElement.getAttribute('data-theme') === 'night' ? 'day' : 'night');
});
applyTheme(store.get('theme', 'day'));

/* ---------- الورقة السفلية ---------- */
function openSheet(title, html) {
  sheetTitle.textContent = title;
  sheetContent.innerHTML = html;
  sheetContent.scrollTop = 0;
  sheet.hidden = false;
  document.body.style.overflow = 'hidden';
  const btn = sheet.querySelector('[data-close]');
  if (btn) btn.focus({ preventScroll: true });
}
function closeSheet() {
  sheet.hidden = true;
  document.body.style.overflow = '';
  state.queue = []; state.qi = 0;
  if (state.audio) { try { state.audio.pause(); } catch (e) {} }
}
sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });

/* ---------- البيانات ---------- */
async function ensureData() {
  if (state.data) return state.data;
  const r = await fetch('data.json');
  if (!r.ok) throw new Error('data');
  state.data = await r.json();
  return state.data;
}
async function ensureGeo() {
  if (state.geo) return state.geo;
  const r = await fetch('geo.json');
  if (!r.ok) throw new Error('geo');
  state.geo = await r.json();
  return state.geo;
}
async function ensureBinaa() {
  if (state.binaa) return state.binaa;
  const r = await fetch('binaa.json');
  if (!r.ok) throw new Error('binaa');
  state.binaa = await r.json();
  return state.binaa;
}
async function ensureChapters() {
  if (state.chapters) return state.chapters;
  const cached = store.get('chapters', null);
  if (cached && cached.length === 114) { state.chapters = cached; return cached; }
  try {
    const r = await fetch(API + '/chapters?language=ar');
    if (!r.ok) throw new Error('ch');
    const j = await r.json();
    state.chapters = j.chapters;
    store.set('chapters', j.chapters);
  } catch (e) {
    state.chapters = cached || [];
  }
  return state.chapters;
}
const chapterOf = n => (state.chapters || []).find(c => c.id === +n) || null;

/* ---------- الصوت ---------- */
function audioURL(key, folder) {
  const [s, a] = key.split(':');
  return 'https://everyayah.com/data/' + folder + '/' + String(s).padStart(3, '0') + String(a).padStart(3, '0') + '.mp3';
}
function reciter() {
  const f = store.get('reciter', RECITERS[0].folder);
  return RECITERS.some(r => r.folder === f) ? f : RECITERS[0].folder;
}
function getAudio() {
  if (!state.audio) {
    state.audio = new Audio();
    state.audio.preload = 'none';
    state.audio.id = 'quranAudio';
    state.audio.style.display = 'none';
    document.body.appendChild(state.audio);
    state.audio.addEventListener('ended', () => playNext());
  }
  return state.audio;
}
function highlight(key) {
  document.querySelectorAll('.ayah.is-playing').forEach(n => n.classList.remove('is-playing'));
  if (key) {
    const n = document.querySelector('.ayah[data-key="' + key + '"]');
    if (n) { n.classList.add('is-playing'); }
  }
}
function playKey(key) {
  state.queue = [key]; state.qi = 0; playNext();
}
function playList(keys) {
  state.queue = keys.slice(); state.qi = 0; playNext();
}
function playNext() {
  const audio = getAudio();
  if (state.qi >= state.queue.length) { highlight(null); return; }
  const key = state.queue[state.qi++];
  audio.src = audioURL(key, reciter());
  highlight(key);
  audio.play().catch(() => { highlight(null); });
}

/* ---------- أدوات مشتركة للعرض ---------- */
function sourceLine(x) {
  const parts = [];
  if (x.source) parts.push(esc(x.source) + (x.number ? ' (' + esc(x.number) + ')' : ''));
  if (x.grade) parts.push('<span class="grade">' + esc(cleanGrade(x.grade)) + '</span>');
  if (x.rawi) parts.push('رواه ' + esc(x.rawi));
  let s = parts.join(' · ');
  if (x.takhrij) s += '<br>' + esc(String(x.takhrij).replace(/\s*التصنيف الموضوعي[\s\S]*$/, ''));
  if (x.url) s += ' · <a href="' + esc(x.url) + '" target="_blank" rel="noopener">الدرر السنية</a>';
  return '<div class="src">' + s + '</div>';
}
function memorised() { return store.get('mem', { pages: {}, ayahs: {} }); }
function saveMem(m) { store.set('mem', m); }

/* ================= القرآن ================= */
async function renderQuran(arg) {
  const last = store.get('lastPage', 1);
  const page = Math.min(PAGES, Math.max(1, parseInt(arg || last, 10) || 1));
  state.currentPage = page;
  view.innerHTML =
    '<div class="pagebar">' +
      '<span class="where" id="where">صفحة ' + arNum(page) + ' من ' + arNum(PAGES) + '</span>' +
      '<div class="pager">' +
        '<button type="button" id="prevPage" ' + (page <= 1 ? 'disabled' : '') + '>السابقة</button>' +
        '<button type="button" id="nextPage" ' + (page >= PAGES ? 'disabled' : '') + '>التالية</button>' +
      '</div>' +
    '</div>' +
    '<div class="reader">' +
      '<div class="spine">' +
        '<span class="pnum" id="spineNum">' + arNum(page) + '</span>' +
        '<span class="juz" id="spineJuz"></span>' +
        '<span class="mem-dot" id="spineDot" hidden></span>' +
      '</div>' +
      '<div id="pageBody"><p class="skeleton">جارٍ تحميل الصفحة…</p></div>' +
    '</div>' +
    '<div class="reader-tools" id="readerTools"></div>';

  document.getElementById('prevPage').addEventListener('click', () => go(page - 1));
  document.getElementById('nextPage').addEventListener('click', () => go(page + 1));
  store.set('lastPage', page);
  await loadPage(page);
}
function go(p) {
  if (p < 1 || p > PAGES) return;
  location.hash = '#/quran/' + p;
}

async function fetchVerses(page) {
  if (pageCache.has(page)) return pageCache.get(page);
  let out = [], next = 1;
  while (next) {
    const r = await fetch(API + '/verses/by_page/' + page + '?fields=text_uthmani&per_page=50&page=' + next);
    if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json();
    out = out.concat(j.verses || []);
    next = j.pagination && j.pagination.next_page;
    if (out.length > 400) break;
  }
  pageCache.set(page, out);
  return out;
}

async function loadPage(page) {
  const body = document.getElementById('pageBody');
  const tools = document.getElementById('readerTools');
  let verses;
  try {
    [verses] = await Promise.all([fetchVerses(page), ensureChapters()]);
  } catch (e) {
    body.innerHTML = '<p class="err">مش قادر أحمّل الصفحة دلوقتي. اتأكد من الإنترنت وجرّب تاني.</p>';
    tools.innerHTML = '<button class="chip" type="button" id="retry">جرّب تاني</button>';
    document.getElementById('retry').addEventListener('click', () => loadPage(page));
    return;
  }
  if (!verses.length) { body.innerHTML = '<p class="empty">الصفحة دي فاضية.</p>'; return; }

  const m = memorised();
  const juz = verses[0].juz_number;
  document.getElementById('spineJuz').textContent = 'الجزء ' + arNum(juz);
  document.getElementById('spineDot').hidden = !m.pages[page];

  let html = '', prevSura = null;
  verses.forEach(v => {
    const [s, a] = v.verse_key.split(':');
    if (s !== prevSura) {
      const c = chapterOf(s);
      const place = c ? (c.revelation_place === 'makkah' ? 'مكية' : 'مدنية') : '';
      html += '<div class="surah-band"><span>' + esc(c ? c.name_arabic : 'سورة ' + s) + '</span>' +
              '<span class="meta">' + esc(place) + (c ? ' · ' + arNum(c.verses_count) + ' آية' : '') + '</span></div>';
      if (+a === 1 && s !== '1' && s !== '9') html += '<div class="bismillah">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>';
      prevSura = s;
    }
    const mem = m.ayahs[v.verse_key] ? ' is-mem' : '';
    html += '<span class="ayah' + mem + '" data-key="' + esc(v.verse_key) + '" role="button" tabindex="0" ' +
            'aria-label="الآية ' + arNum(a) + '">' + esc(v.text_uthmani) +
            '<span class="ay">' + arNum(a) + '</span> </span>';
  });
  body.innerHTML = '<div class="page' + (verses.length < 10 ? ' sparse' : '') + '"><p class="qtext">' + html + '</p></div>';

  body.querySelectorAll('.ayah').forEach(node => {
    const open = () => openAyah(node.dataset.key);
    node.addEventListener('click', open);
    node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });

  const marked = !!m.pages[page];
  const memCount = Object.keys(m.pages).length;
  tools.innerHTML =
    '<button class="chip" type="button" id="playPage"><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7Z"/></svg>تلاوة الصفحة</button>' +
    '<button class="chip" type="button" id="markPage" aria-pressed="' + marked + '">' +
      '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>' + (marked ? 'الصفحة محفوظة' : 'حفظت الصفحة') + '</button>' +
    '<select class="chip" id="reciter" aria-label="القارئ">' +
      RECITERS.map(r => '<option value="' + r.folder + '"' + (r.folder === reciter() ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') +
    '</select>' +
    '<button class="chip" type="button" id="memList">المحفوظ: ' + arNum(memCount) + '</button>';

  document.getElementById('playPage').addEventListener('click', () => playList(verses.map(v => v.verse_key)));
  document.getElementById('reciter').addEventListener('change', e => { store.set('reciter', e.target.value); });
  document.getElementById('markPage').addEventListener('click', () => {
    const mm = memorised();
    if (mm.pages[page]) delete mm.pages[page]; else mm.pages[page] = true;
    saveMem(mm);
    loadPage(page);
  });
  document.getElementById('memList').addEventListener('click', showMemorised);
}

function showMemorised() {
  const m = memorised();
  const pages = Object.keys(m.pages).map(Number).sort((a, b) => a - b);
  const ayahs = Object.keys(m.ayahs);
  let html = '';
  if (!pages.length && !ayahs.length) {
    html = '<p class="empty">لسه مفيش حاجة محفوظة. علّم على آية أو صفحة كاملة وهيظهر هنا، وتقدر ترجع ليه في أي وقت.</p>';
  } else {
    if (pages.length) {
      html += '<h4 class="lede">صفحات محفوظة</h4><div class="sheet-actions">' +
        pages.map(p => '<button class="chip" type="button" data-page="' + p + '">صفحة ' + arNum(p) + '</button>').join('') + '</div>';
    }
    if (ayahs.length) {
      html += '<h4 class="lede">آيات محفوظة</h4><div class="sheet-actions">' +
        ayahs.slice(0, 60).map(k => '<button class="chip" type="button" data-ayah="' + esc(k) + '">' + esc(k.replace(':', ' : ')) + '</button>').join('') + '</div>';
    }
  }
  openSheet('المحفوظ', html);
  sheetContent.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => {
    closeSheet(); go(+b.dataset.page);
  }));
  sheetContent.querySelectorAll('[data-ayah]').forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.ayah;
    closeSheet(); playKey(key);
  }));
}

async function openAyah(key) {
  const [s, a] = key.split(':');
  const c = chapterOf(s);
  const m = memorised();
  const isMem = !!m.ayahs[key];
  const node = document.querySelector('.ayah[data-key="' + key + '"]');
  const text = node ? node.childNodes[0].textContent : '';
  openSheet(
    (c ? c.name_arabic : 'سورة ' + s) + ' · الآية ' + arNum(a),
    '<p class="matn">' + esc(text) + '</p>' +
    '<div class="sheet-actions">' +
      '<button class="chip" type="button" id="playAyah"><svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7Z"/></svg>تشغيل</button>' +
      '<button class="chip" type="button" id="memAyah" aria-pressed="' + isMem + '">' +
        '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>' + (isMem ? 'الآية محفوظة' : 'حفظت الآية') + '</button>' +
    '</div>' +
    '<div class="tafsir" id="tafsirBox"><p class="skeleton">جارٍ تحميل التفسير…</p></div>' +
    '<div class="src">التفسير: تفسير البغوي، من api.quran.com</div>'
  );
  document.getElementById('playAyah').addEventListener('click', () => playKey(key));
  document.getElementById('memAyah').addEventListener('click', e => {
    const mm = memorised();
    if (mm.ayahs[key]) delete mm.ayahs[key]; else mm.ayahs[key] = true;
    saveMem(mm);
    if (node) node.classList.toggle('is-mem');
    const b = e.currentTarget;
    const on = !!mm.ayahs[key];
    b.setAttribute('aria-pressed', String(on));
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>' + (on ? 'الآية محفوظة' : 'حفظت الآية');
  });
  const box = document.getElementById('tafsirBox');
  try {
    const r = await fetch(API + '/tafsirs/' + TAFSIR_ID + '/by_ayah/' + key);
    if (!r.ok) throw new Error('t');
    const j = await r.json();
    const t = stripTags(j.tafsir && j.tafsir.text).trim();
    box.innerHTML = t ? '<h4>التفسير</h4><p>' + esc(t) + '</p>' : '<p class="empty">التفسير مش متاح للآية دي دلوقتي.</p>';
  } catch (e) {
    box.innerHTML = '<p class="err">التفسير مش راضي يحمّل. جرّب تفتح الآية تاني والنت شغال.</p>';
  }
}

/* ================= الأذكار ================= */
async function renderAdhkar() {
  const d = await ensureData();
  const a = d.adhkar;
  const today = todayCairo();
  let st = store.get('adhkar', null);
  if (!st || st.date !== today) {
    st = { date: today, left: {} };
    a.items.forEach((it, i) => { st.left[i] = it.repeat; });
    store.set('adhkar', st);
  }
  view.innerHTML =
    '<h2 class="section-title">' + esc(a.title) + '</h2>' +
    '<p class="lede">عدّاد لكل ذكر: دوس على الدايرة بعد كل مرة. العدد بيفضل محفوظ طول اليوم.</p>' +
    '<div class="progress"><span id="pcount"></span><span class="bar"><i id="pbar"></i></span></div>' +
    '<div id="adhkarList"></div>' +
    '<div class="note">المصدر: ' + esc(a.source) + ' — <a href="' + esc(a.sourceUrl) + '" target="_blank" rel="noopener">الباب كامل</a>.</div>';
  const list = document.getElementById('adhkarList');
  list.innerHTML = a.items.map((it, i) =>
    '<div class="dhikr">' +
      '<p class="txt">' + esc(it.text) + '</p>' +
      '<button class="counter' + (st.left[i] === 0 ? ' done' : '') + '" type="button" data-i="' + i + '" ' +
        'aria-label="باقي ' + arNum(st.left[i]) + ' من ' + arNum(it.repeat) + '">' +
        (st.left[i] === 0 ? '✓' : arNum(st.left[i])) + '</button>' +
    '</div>'
  ).join('');
  const updateProgress = () => {
    const done = a.items.filter((it, i) => st.left[i] === 0).length;
    document.getElementById('pcount').textContent = arNum(done) + ' من ' + arNum(a.items.length);
    document.getElementById('pbar').style.width = (done / a.items.length * 100) + '%';
  };
  updateProgress();
  list.addEventListener('click', e => {
    const b = e.target.closest('.counter');
    if (!b) return;
    const i = +b.dataset.i;
    if (st.left[i] > 0) {
      st.left[i]--;
      store.set('adhkar', st);
      if (st.left[i] === 0) { b.classList.add('done'); b.textContent = '✓'; }
      else b.textContent = arNum(st.left[i]);
      b.setAttribute('aria-label', 'باقي ' + arNum(st.left[i]) + ' من ' + arNum(a.items[i].repeat));
      updateProgress();
    }
  });
}

/* ================= الأدعية ================= */
async function renderDuas() {
  const d = await ensureData();
  view.innerHTML =
    '<h2 class="section-title">الأدعية</h2>' +
    '<p class="lede">مجموعة أدعية من حصن المسلم، مرتبة بالموقف. دوس على القسم يفتح.</p>' +
    d.duas.map((c, i) =>
      '<details class="acc"' + (i === 0 ? ' open' : '') + '>' +
        '<summary>' + esc(c.cat) + '</summary>' +
        '<div class="body">' + c.items.map(it => '<p>' + esc(it.text) + '</p>').join('') + '</div>' +
      '</details>'
    ).join('') +
    '<div class="note">المصدر: حصن المسلم للقيعاني، عبر <a href="https://www.hisnmuslim.com" target="_blank" rel="noopener">hisnmuslim.com</a>.</div>';
}

/* ================= الحديث ================= */
async function renderHadith() {
  const d = await ensureData();
  view.innerHTML =
    '<h2 class="section-title">أحاديث بشرحها</h2>' +
    '<p class="lede">كل حديث بكتابه ورقمه وحكم المحدث عليه، والشرح من الموسوعة الحديثية.</p>' +
    d.hadith.map(x =>
      '<article class="entry">' +
        '<h3>' + esc(x.topic) + '</h3>' +
        '<p class="matn">' + esc(x.matn) + '</p>' +
        '<details><summary>الشرح</summary><p class="sharh">' + esc(x.sharh) + '</p></details>' +
        sourceLine(x) +
      '</article>'
    ).join('') +
    '<div class="note">الأحاديث والشرح والحكم: <a href="https://dorar.net" target="_blank" rel="noopener">الدرر السنية — الموسوعة الحديثية</a>.</div>';
}

/* ================= الطب النبوي ================= */
async function renderTibb() {
  const d = await ensureData();
  view.innerHTML =
    '<h2 class="section-title">الطب النبوي</h2>' +
    '<p class="lede">ما ثبت عن النبي ﷺ في التداوي، وكل واحد بكتابه ورقمه وحكمه. ده مش بديل عن الطبيب.</p>' +
    d.tibb.map(x =>
      '<article class="entry">' +
        '<h3>' + esc(x.topic) + '</h3>' +
        '<p class="matn">' + esc(x.matn) + '</p>' +
        '<details><summary>الشرح</summary><p class="sharh">' + esc(x.sharh) + '</p></details>' +
        sourceLine(x) +
      '</article>'
    ).join('') +
    '<div class="note">المصدر: <a href="https://dorar.net" target="_blank" rel="noopener">الدرر السنية — الموسوعة الحديثية</a>. مفيش هنا أي وصفة طبية من عندنا.</div>';
}

/* ================= السيرة ================= */
async function renderSeerah() {
  const [d, geo] = await Promise.all([ensureData(), ensureGeo()]);
  const ev = d.seerah.events;
  const places = [];
  ev.forEach(e => {
    const p = places.find(x => x.place === e.place);
    if (p) p.events.push(e); else places.push({ place: e.place, lat: e.lat, lon: e.lon, events: [e] });
  });
  const [lon0, lat0, lon1, lat1] = geo.bbox;
  const px = lon => ((lon - lon0) / (lon1 - lon0)) * geo.w;
  const py = lat => ((lat1 - lat) / (lat1 - lat0)) * geo.h;

  const mecca = places.find(p => p.place === 'مكة المكرمة');
  const madina = places.find(p => p.place === 'المدينة المنورة');
  const near = p => mecca && Math.hypot(px(p.lon) - px(mecca.lon), py(p.lat) - py(mecca.lat)) < 46;
  const cluster = places.filter(p => p !== mecca && near(p));
  const far = places.filter(p => p !== mecca && !near(p));

  const W = geo.w, H = geo.h;
  const VIEWS = { all: [85, 30, 275, 452], hijaz: [188, 386, 164, 96] };

  const land = geo.countries.map(c => '<path class="land" d="' + c.d + '"/>').join('');
  const hijra = mecca && madina
    ? '<path class="hijra" d="M' + px(mecca.lon).toFixed(1) + ',' + py(mecca.lat).toFixed(1) +
      ' L' + px(39.8498).toFixed(1) + ',' + py(21.3773).toFixed(1) +
      ' Q' + px(37.9).toFixed(1) + ',' + py(26.2).toFixed(1) + ' ' + px(madina.lon).toFixed(1) + ',' + py(madina.lat).toFixed(1) + '"/>' +
      '<text class="route-label" text-anchor="middle" x="' + px(37.6).toFixed(1) + '" y="' + (py(26.0) + 6).toFixed(1) + '">طريق الهجرة</text>'
    : '';

  function drawMap(mode) {
    const svg = document.getElementById('mapSvg');
    if (!svg) return;
    const zoom = mode === 'hijaz';
    svg.setAttribute('viewBox', VIEWS[mode].join(' '));
    svg.classList.toggle('zoomed', zoom);
    const shown = zoom ? places : [mecca].concat(far).filter(Boolean);
    let out = '<rect class="water" x="0" y="0" width="' + W + '" height="' + H + '"/>' + land;
    if (!zoom) out += hijra;
    const OFF = {
      'مكة المكرمة': [0, 30], 'المدينة المنورة': [11, 20, 'start'], 'بدر': [24, 26, 'start'],
      'خيبر': [24, -12, 'start'], 'تبوك': [0, -14], 'مؤتة': [0, -14],
      'جبل أحد': [-11, -12, 'end'], 'الحديبية': [-16, 22, 'end'],
      'غار حراء': [20, -10, 'start'], 'وادي حنين': [14, 26, 'start'], 'الطائف': [0, 24]
    };
    shown.forEach(p => {
      const x = px(p.lon), y = py(p.lat);
      const big = !zoom && p === mecca;
      const off = zoom ? [0, 7] : (OFF[p.place] || [0, 15]);
      out += '<circle class="pin" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (zoom ? 2.4 : (big ? 7 : 5)) + '" data-p="' + esc(p.place) + '"/>';
      const vb = VIEWS[mode];
      let lx = x + off[0], ly = y + off[1], anch = off[2] || 'middle';
      if (lx > vb[0] + vb[2] - 10) { anch = 'end'; lx = vb[0] + vb[2] - 6; }
      else if (lx < vb[0] + 10) { anch = 'start'; lx = vb[0] + 6; }
      if (ly < vb[1] + 14) ly = vb[1] + 14;
      if (ly > vb[1] + vb[3] - 8) ly = vb[1] + vb[3] - 8;
      out += '<text class="pin-label' + (big ? '' : ' small') + '" text-anchor="' + anch + '" x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '">' +
             esc(big ? 'مكة وما حولها' : p.place) + '</text>';
    });
    svg.innerHTML = out;
    svg.querySelectorAll('.pin').forEach(pin => pin.addEventListener('click', () => {
      const p = places.find(x => x.place === pin.dataset.p);
      if (!p) return;
      if (p === mecca && !svg.classList.contains('zoomed')) { drawMap('hijaz'); return; }
      if (p.events.length === 1) return showEvent(p.events[0]);
      openSheet(p.place, '<div class="sheet-actions">' +
        p.events.map(e => '<button class="chip" type="button" data-pick="' + ev.indexOf(e) + '">' + esc(e.title) + '</button>').join('') +
        '</div>');
      sheetContent.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => showEvent(ev[+b.dataset.pick])));
    }));
  }

  view.innerHTML =
    '<h2 class="section-title">خريطة السيرة</h2>' +
    '<p class="lede">دوس على أي علامة على الخريطة، أو على حدث من اللي تحت، تشوف تاريخه ومكانه والآيات اللي نزلت فيه.</p>' +
    '<div class="mapwrap"><svg class="map" id="mapSvg" role="img" aria-label="خريطة مواضع أحداث السيرة في الجزيرة العربية والشام"></svg></div>' +
    '<div class="map-controls">' +
      '<button class="chip" type="button" id="zoomHijaz">تكبير الحجاز</button>' +
      '<button class="chip" type="button" id="zoomAll">الخريطة كلها</button>' +
    '</div>' +
    '<div class="legend">' +
      '<span><i class="dot"></i>موضع حدث</span>' +
      '<span><i class="dash"></i>طريق الهجرة</span>' +
      '<span>دوس على مكة تشوف المواضع اللي حواليها</span>' +
    '</div>' +
    '<ol class="timeline">' +
      ev.map((e, i) =>
        '<li><button type="button" data-ev="' + i + '">' +
          '<span class="t">' + esc(e.title) + '</span>' +
          '<span class="d">' + esc(e.hijri) + '</span>' +
        '</button></li>'
      ).join('') +
    '</ol>' +
    '<h2 class="section-title">الصحابة</h2>' +
    '<p class="lede">لكل واحد حديث صحيح فيه قصته، بكتابه ورقمه وحكمه.</p>' +
    '<ol class="timeline">' +
      d.seerah.companions.map((c, i) =>
        '<li><button type="button" data-comp="' + i + '">' +
          '<span class="t">' + esc(c.name) + '</span>' +
          '<span class="d">' + esc(c.source || '') + '</span>' +
        '</button></li>'
      ).join('') +
    '</ol>' +
    '<div class="note">التواريخ من المقالات الموسوعية الموثقة لكل غزوة، والآيات من المصحف، وأحاديث الصحابة من الدرر السنية. راجع <a href="https://dorar.net" target="_blank" rel="noopener">الموسوعة الحديثية</a> لأي حديث.</div>';

  drawMap('all');
  document.getElementById('zoomHijaz').addEventListener('click', () => drawMap('hijaz'));
  document.getElementById('zoomAll').addEventListener('click', () => drawMap('all'));

  const showEvent = e => {
    const verses = e.verses.map(v =>
      '<p class="ayah-quote">' + esc(v.text) + ' <span class="ref">﴿' + esc(v.ref) + '﴾</span></p>'
    ).join('');
    openSheet(e.title,
      '<div class="src">' + esc(e.hijri) + (e.ce ? ' · ' + esc(e.ce) : '') + ' · ' + esc(e.place) + '</div>' +
      (verses || '<p class="empty">مفيش آية محددة لهذا الحدث في المصحف.</p>')
    );
  };
  const showCompanion = c => {
    openSheet(c.name,
      '<p class="matn">' + esc(c.matn) + '</p>' +
      '<details open><summary>الشرح</summary><p class="sharh">' + esc(c.sharh) + '</p></details>' +
      sourceLine(c)
    );
  };
  view.querySelectorAll('[data-ev]').forEach(b => b.addEventListener('click', () => showEvent(ev[+b.dataset.ev])));
  view.querySelectorAll('[data-comp]').forEach(b => b.addEventListener('click', () => showCompanion(d.seerah.companions[+b.dataset.comp])));
  view.querySelectorAll('.pin').forEach(pin => pin.addEventListener('click', () => {
    const p = places[+pin.dataset.p];
    if (p.events.length === 1) return showEvent(p.events[0]);
    openSheet(p.place, '<div class="sheet-actions">' +
      p.events.map((e, i) => '<button class="chip" type="button" data-pick="' + ev.indexOf(e) + '">' + esc(e.title) + '</button>').join('') +
      '</div>');
    sheetContent.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => showEvent(ev[+b.dataset.pick])));
  }));
}

/* ================= البناء المنهجي ================= */
async function renderBinaa() {
  const b = await ensureBinaa();
  const marks = store.get('binaa', {});
  const stages = [];
  b.levels.forEach(l => l.stages.forEach(s => stages.push({ s: s, level: l.name })));
  const total = stages.length;
  const doneN = stages.filter(x => marks[x.s.id]).length;

  const itemLine = i =>
    '<li><span class="bk">' + esc(i.t) + (i.by ? ' <span class="by">· ' + esc(i.by) + '</span>' : '') + '</span></li>';

  const cards = stages.map((x, idx) => {
    const s = x.s;
    const books = s.items.filter(i => i.kind === 'كتاب');
    const shown = (books.length ? books : s.items).slice(0, 3);
    const rest = s.items.length - shown.length;
    const on = !!marks[s.id];
    return '<li class="' + (on ? 'done' : '') + '">' +
      '<span class="node">' + arNum(idx + 1) + '</span>' +
      '<div class="stage" data-open="' + s.id + '">' +
        '<div class="stage-top">' +
          '<div><span class="stage-level">' + esc(x.level) + '</span>' +
          '<h3>' + esc(s.title) + '</h3></div>' +
          '<button class="mark" type="button" data-mark="' + s.id + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
            (on ? 'خلصت ✓' : 'علّم كمخلص') + '</button>' +
        '</div>' +
        '<p class="covers">' + esc(s.covers) + '</p>' +
        (shown.length ? '<ul class="books">' + shown.map(itemLine).join('') + '</ul>' : '') +
        '<div class="stage-foot">' +
          '<span class="batch">' + esc(s.sub || '') + '</span>' +
          '<button class="more" type="button">' + (rest > 0 ? 'و' + arNum(rest) + ' كمان · ' : '') + 'التفاصيل</button>' +
        '</div>' +
      '</div>' +
    '</li>';
  }).join('');

  view.innerHTML =
    '<h2 class="section-title">خريطة البناء المنهجي</h2>' +
    '<p class="lede">الطريق مرتّب من أول مرحلة لآخر مستوى: كل مرحلة بكتبها واللي بتغطيه، وعلّم عليها لما تخلصها.</p>' +
    '<div class="prog-head"><h3>' + esc(b.program.name) + '</h3>' +
      '<p>' + esc(b.program.line) + '</p>' +
      '<p style="margin-top:6px">' + esc(b.program.by) + '</p></div>' +
    '<div class="prog-meta">' + b.program.meta.map(m =>
      '<div><b>' + esc(m.v) + '</b><span>' + esc(m.k) + '</span></div>').join('') + '</div>' +
    '<div class="progress path-progress"><span class="bar"><i id="binaaBar" style="width:' + Math.round(doneN / total * 100) + '%"></i></span>' +
      '<span class="lbl">خلصت <b id="binaaDone">' + arNum(doneN) + '</b> من ' + arNum(total) + '</span></div>' +
    '<ol class="path">' + cards + '</ol>' +
    '<h2 class="section-title">البرنامج نفسه</h2>' +
    '<ul class="facts">' + b.program.facts.map(f => '<li>' + esc(f) + '</li>').join('') + '</ul>' +
    '<h2 class="section-title">المصادر</h2>' +
    '<ul class="srclist">' + b.sources.map(x =>
      '<li><a href="' + esc(x.u) + '" target="_blank" rel="noopener">' + esc(x.t) + '</a></li>').join('') + '</ul>' +
    '<div class="note">' + esc(b.disclaimer) + '</div>';

  const openStage = (s, level) => {
    let html = '<div class="src">' + esc(level) + (s.sub ? ' · ' + esc(s.sub) : '') + '</div>' +
      '<p class="lede">' + esc(s.covers) + '</p>';
    [['كتاب', 'الكتب'], ['محاضرة', 'المواد المرئية']].forEach(g => {
      const list = s.items.filter(i => i.kind === g[0]);
      if (!list.length) return;
      html += '<h4 class="sheet-h">' + g[1] + '</h4><ul class="books big">' + list.map(itemLine).join('') + '</ul>';
    });
    if (!s.items.length) html += '<p class="empty">مفيش قائمة مقررات منشورة للمرحلة دي.</p>';
    if (s.note) html += '<p class="note">' + esc(s.note) + '</p>';
    html += '<div class="note">المصدر: ' + esc(s.source) + '</div>';
    openSheet(s.title, html);
  };

  view.querySelectorAll('[data-mark]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.mark;
      const m = store.get('binaa', {});
      if (m[id]) delete m[id]; else m[id] = todayCairo();
      store.set('binaa', m);
      const li = btn.closest('li');
      const on = !!m[id];
      li.classList.toggle('done', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.textContent = on ? 'خلصت ✓' : 'علّم كمخلص';
      const n = stages.filter(x => m[x.s.id]).length;
      document.getElementById('binaaDone').textContent = arNum(n);
      document.getElementById('binaaBar').style.width = Math.round(n / total * 100) + '%';
    });
  });
  view.querySelectorAll('[data-open]').forEach(el => {
    const st = stages.find(x => x.s.id === el.dataset.open);
    if (!st) return;
    el.addEventListener('click', () => openStage(st.s, st.level));
  });
}

/* ================= التوجيه ================= */
const routes = { quran: renderQuran, adhkar: renderAdhkar, duas: renderDuas, hadith: renderHadith, tibb: renderTibb, seerah: renderSeerah, binaa: renderBinaa };

async function route() {
  if (!sheet.hidden) closeSheet();
  const hash = location.hash.replace(/^#\/?/, '');
  const parts = hash.split('/');
  const tab = routes[parts[0]] ? parts[0] : 'quran';
  tabs.forEach(a => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  try {
    await routes[tab](parts[1]);
  } catch (e) {
    view.innerHTML = '<p class="err">حصلت مشكلة في تحميل القسم. اتأكد من الإنترنت وجرّب تاني.</p>';
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();

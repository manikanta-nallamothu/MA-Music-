/* =======================================================================
   Wavecase — an upgraded, local-only music player.
   No server, no real accounts: "login" is a name + icon saved in this
   browser (localStorage), and uploaded audio files are kept in this
   browser's IndexedDB so your library survives a refresh.
   ======================================================================= */

/* ---------------------------- tiny utilities --------------------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  $('#toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/* ---------------------------- localStorage ------------------------------ */
const LS = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage full/unavailable */ } }
};

/* ---------------------------- IndexedDB (blobs) -------------------------- */
const IDB = {
  _dbPromise: null,
  open() {
    if (this._dbPromise) return this._dbPromise;
    this._dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('wavecase-db', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('uploads');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this._dbPromise;
  },
  async put(id, blob) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('uploads', 'readwrite');
      tx.objectStore('uploads').put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
  async get(id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('uploads', 'readonly');
      const req = tx.objectStore('uploads').get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },
  async delete(id) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('uploads', 'readwrite');
      tx.objectStore('uploads').delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
};

/* ---------------------------- seed library ------------------------------- */
// Original three tracks, plus a handful of SoundHelix demo tracks. SoundHelix
// serves permissive CORS headers, so unlike the freemusicarchive links, the
// Download and Trim-to-ringtone features work reliably on these.
const SEED_TRACKS = [
  { id: 'seed-1', type: 'url', name: 'Night Owl', artist: 'Broke For Free',
    image: 'https://images.pexels.com/photos/2264753/pexels-photo-2264753.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=250&w=250',
    path: 'https://files.freemusicarchive.org/storage-freemusicarchive-org/music/WFMU/Broke_For_Free/Directionless_EP/Broke_For_Free_-_01_-_Night_Owl.mp3' },
  { id: 'seed-2', type: 'url', name: 'Enthusiast', artist: 'Tours',
    image: 'https://images.pexels.com/photos/3100835/pexels-photo-3100835.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=250&w=250',
    path: 'https://files.freemusicarchive.org/storage-freemusicarchive-org/music/no_curator/Tours/Enthusiast/Tours_-_01_-_Enthusiast.mp3' },
  { id: 'seed-3', type: 'url', name: 'Shipping Lanes', artist: 'Chad Crouch',
    image: 'https://images.pexels.com/photos/1717969/pexels-photo-1717969.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=250&w=250',
    path: 'https://files.freemusicarchive.org/storage-freemusicarchive-org/music/ccCommunity/Chad_Crouch/Arps/Chad_Crouch_-_Shipping_Lanes.mp3' },
  { id: 'seed-4', type: 'url', name: 'Song 1', artist: 'SoundHelix',
    image: 'https://picsum.photos/seed/wave1/250', path: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
  { id: 'seed-5', type: 'url', name: 'Song 2', artist: 'SoundHelix',
    image: 'https://picsum.photos/seed/wave2/250', path: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3' },
  { id: 'seed-6', type: 'url', name: 'Song 3', artist: 'SoundHelix',
    image: 'https://picsum.photos/seed/wave3/250', path: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
  { id: 'seed-7', type: 'url', name: 'Song 4', artist: 'SoundHelix',
    image: 'https://picsum.photos/seed/wave4/250', path: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3' },
  { id: 'seed-8', type: 'url', name: 'Song 5', artist: 'SoundHelix',
    image: 'https://picsum.photos/seed/wave5/250', path: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3' },
];

/* ------------------------------ app state -------------------------------- */
const state = {
  library: [],                 // SEED_TRACKS + uploaded metadata
  playlists: LS.get('wc_playlists', []),          // [{id, name, trackIds:[]}]
  favorites: new Set(LS.get('wc_favorites', [])),
  recent: LS.get('wc_recent', []),                // array of ids, newest first
  profile: LS.get('wc_profile', null),
  theme: LS.get('wc_theme', 'dark'),
  view: { type: 'library' },
  searchTerm: '',
  queue: [],                   // array of track ids
  queueIndex: -1,
  shuffleHistory: [],
  shuffle: false,
  repeat: 'off',                // off | all | one
};

const uploadMeta = LS.get('wc_uploads', []); // [{id,name,artist,fileName}]
state.library = [...SEED_TRACKS, ...uploadMeta.map(u => ({ ...u, type: 'upload' }))];

const objectUrlCache = new Map(); // id -> blob URL, for uploads

function findTrack(id) { return state.library.find(t => t.id === id); }
function persistLibraryUploads() {
  const uploads = state.library.filter(t => t.type === 'upload')
    .map(({ id, name, artist, fileName }) => ({ id, name, artist, fileName }));
  LS.set('wc_uploads', uploads);
}

/* ------------------------------ DOM refs --------------------------------- */
const audioEl = $('#curr-track');
const seekSlider = $('#seek-slider');
const volumeSlider = $('#volume-slider');
const currTimeEl = $('#curr-time');
const totalTimeEl = $('#total-time');
const playpauseBtn = $('#playpause-btn');
const miniArt = $('#mini-art');
const miniName = $('#mini-name');
const miniArtist = $('#mini-artist');
const likeBtn = $('#like-btn');
const contentView = $('#content-view');
const queuePanel = $('#queue-panel');
const queueList = $('#queue-list');
const playlistListEl = $('#playlist-list');

let isSeeking = false;

/* ------------------------------ onboarding -------------------------------- */
const AVATARS = ['🎧', '🎵', '🎸', '🥁', '🎹', '🌙', '⚡', '🌊'];

function initOnboarding() {
  if (state.profile) { applyProfileToUI(); return; }
  const overlay = $('#onboard');
  overlay.classList.remove('hidden');
  const grid = $('#onboard-avatars');
  grid.innerHTML = AVATARS.map(a => `<div class="avatar-choice" data-avatar="${a}">${a}</div>`).join('');
  let chosenAvatar = null;
  const nameInput = $('#onboard-name');
  const submitBtn = $('#onboard-submit');

  function refresh() {
    submitBtn.disabled = !(nameInput.value.trim() && chosenAvatar);
  }
  grid.addEventListener('click', (e) => {
    const el = e.target.closest('.avatar-choice');
    if (!el) return;
    $$('.avatar-choice', grid).forEach(c => c.classList.remove('selected'));
    el.classList.add('selected');
    chosenAvatar = el.dataset.avatar;
    refresh();
  });
  nameInput.addEventListener('input', refresh);
  submitBtn.addEventListener('click', () => {
    state.profile = { name: nameInput.value.trim(), avatar: chosenAvatar };
    LS.set('wc_profile', state.profile);
    overlay.classList.add('hidden');
    applyProfileToUI();
    toast(`Welcome, ${state.profile.name}!`);
  });
}

function applyProfileToUI() {
  $('#profile-avatar').textContent = state.profile.avatar;
  $('#profile-name').textContent = state.profile.name;
}

$('#profile-btn').addEventListener('click', () => openEditProfileModal());

function openEditProfileModal() {
  openModal(`
    <h2>Edit profile</h2>
    <label class="field-label">Your name</label>
    <input type="text" id="edit-name" value="${escapeHtml(state.profile.name)}" maxlength="24">
    <label class="field-label">Icon</label>
    <div class="avatar-grid" id="edit-avatars">
      ${AVATARS.map(a => `<div class="avatar-choice ${a === state.profile.avatar ? 'selected' : ''}" data-avatar="${a}">${a}</div>`).join('')}
    </div>
    <div class="modal-actions" style="margin-top:20px;">
      <button class="cancel-btn" id="danger-reset">Reset all local data</button>
      <button class="confirm-btn" id="save-profile">Save</button>
    </div>
  `);
  let avatar = state.profile.avatar;
  $$('#edit-avatars .avatar-choice').forEach(el => el.addEventListener('click', () => {
    $$('#edit-avatars .avatar-choice').forEach(c => c.classList.remove('selected'));
    el.classList.add('selected');
    avatar = el.dataset.avatar;
  }));
  $('#save-profile').addEventListener('click', () => {
    state.profile.name = $('#edit-name').value.trim() || state.profile.name;
    state.profile.avatar = avatar;
    LS.set('wc_profile', state.profile);
    applyProfileToUI();
    closeModal();
  });
  $('#danger-reset').addEventListener('click', () => {
    if (!confirm('This clears your playlists, likes, profile, and uploaded files from this browser. Continue?')) return;
    ['wc_profile', 'wc_playlists', 'wc_favorites', 'wc_recent', 'wc_uploads', 'wc_theme'].forEach(k => localStorage.removeItem(k));
    indexedDB.deleteDatabase('wavecase-db');
    location.reload();
  });
}

function escapeHtml(s) { return (s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ------------------------------ modal helpers ----------------------------- */
function openModal(innerHtml) {
  $('#modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal-card">${innerHtml}</div></div>`;
  $('.modal-backdrop').addEventListener('click', (e) => { if (e.target.classList.contains('modal-backdrop')) closeModal(); });
}
function closeModal() { $('#modal-root').innerHTML = ''; }

/* ------------------------------ theme ------------------------------------- */
function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  $('#theme-toggle').innerHTML = state.theme === 'dark' ? '<i class="fa fa-moon"></i>' : '<i class="fa fa-sun"></i>';
}
$('#theme-toggle').addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  LS.set('wc_theme', state.theme);
  applyTheme();
});

/* ------------------------------ navigation --------------------------------- */
$$('.nav-item').forEach(btn => btn.addEventListener('click', () => {
  $$('.nav-item').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  $$('.playlist-item').forEach(b => b.classList.remove('active'));
  state.view = { type: btn.dataset.view };
  $('#search-input').value = ''; state.searchTerm = '';
  render();
  closeSidebarDrawer();
}));

$('#new-playlist-btn').addEventListener('click', () => promptNewPlaylist());

/* ------------------------------ mobile drawer & menu ------------------------ */
const sidebarEl = $('.sidebar');
const sidebarBackdrop = $('#sidebar-backdrop');
function openSidebarDrawer() { sidebarEl.classList.add('open'); sidebarBackdrop.classList.remove('hidden'); }
function closeSidebarDrawer() { sidebarEl.classList.remove('open'); sidebarBackdrop.classList.add('hidden'); }
$('#mobile-menu-btn').addEventListener('click', openSidebarDrawer);
sidebarBackdrop.addEventListener('click', closeSidebarDrawer);

$('#mobile-more-btn').addEventListener('click', () => {
  if (!currentTrack) { toast('Play a track first'); return; }
  const ctx = state.view.type === 'playlist' ? state.view.id : null;
  openTrackActions(currentTrack.id, ctx);
});

function promptNewPlaylist(afterCreate) {
  openModal(`
    <h2>New playlist</h2>
    <input type="text" id="new-playlist-name" placeholder="Playlist name" maxlength="40">
    <div class="modal-actions">
      <button class="cancel-btn" data-close>Cancel</button>
      <button class="confirm-btn" id="create-playlist-confirm">Create</button>
    </div>
  `);
  $('[data-close]').addEventListener('click', closeModal);
  $('#create-playlist-confirm').addEventListener('click', () => {
    const name = $('#new-playlist-name').value.trim();
    if (!name) return;
    const pl = { id: uid(), name, trackIds: [] };
    state.playlists.push(pl);
    LS.set('wc_playlists', state.playlists);
    closeModal();
    renderPlaylistSidebar();
    if (afterCreate) afterCreate(pl.id);
    else { state.view = { type: 'playlist', id: pl.id }; render(); }
  });
}

function renderPlaylistSidebar() {
  playlistListEl.innerHTML = state.playlists.map(pl => `
    <li class="playlist-item ${state.view.type === 'playlist' && state.view.id === pl.id ? 'active' : ''}" data-id="${pl.id}">
      <i class="fa fa-list-ul"></i> ${escapeHtml(pl.name)} <span class="count">${pl.trackIds.length}</span>
    </li>`).join('') || '';
  $$('.playlist-item', playlistListEl).forEach(li => li.addEventListener('click', () => {
    $$('.nav-item').forEach(b => b.classList.remove('active'));
    $$('.playlist-item').forEach(b => b.classList.remove('active'));
    li.classList.add('active');
    state.view = { type: 'playlist', id: li.dataset.id };
    render();
    closeSidebarDrawer();
  }));
}

/* ------------------------------ search ------------------------------------- */
$('#search-input').addEventListener('input', (e) => {
  state.searchTerm = e.target.value.trim().toLowerCase();
  render();
});

/* ------------------------------ rendering ----------------------------------- */
function currentTrackList() {
  if (state.searchTerm) {
    return state.library.filter(t => t.name.toLowerCase().includes(state.searchTerm) || t.artist.toLowerCase().includes(state.searchTerm));
  }
  switch (state.view.type) {
    case 'library': return state.library;
    case 'liked': return state.library.filter(t => state.favorites.has(t.id));
    case 'recent': return state.recent.map(findTrack).filter(Boolean);
    case 'playlist': {
      const pl = state.playlists.find(p => p.id === state.view.id);
      return pl ? pl.trackIds.map(findTrack).filter(Boolean) : [];
    }
    default: return state.library;
  }
}

function viewHeading() {
  if (state.searchTerm) return `Results for "${state.searchTerm}"`;
  switch (state.view.type) {
    case 'library': return 'Your Library';
    case 'liked': return 'Liked Songs';
    case 'recent': return 'Recently Played';
    case 'playlist': return state.playlists.find(p => p.id === state.view.id)?.name || 'Playlist';
    default: return '';
  }
}

function emptyStateMessage() {
  switch (state.view.type) {
    case 'liked': return 'Songs you like will show up here. Tap the heart on any track.';
    case 'recent': return 'Play something and it will show up here.';
    case 'playlist': return 'This playlist is empty. Add tracks from your library using the ⋯ menu.';
    default: return 'Nothing here yet.';
  }
}

function render() {
  renderPlaylistSidebar();
  const list = currentTrackList();
  const heading = `<div class="view-heading">${escapeHtml(viewHeading())}</div>`;
  if (!list.length) {
    contentView.innerHTML = heading + `<div class="empty-state">${emptyStateMessage()}</div>`;
    return;
  }
  contentView.innerHTML = heading + `<div class="track-grid">${list.map((t, i) => trackRowHtml(t, i)).join('')}</div>`;
  attachTrackRowEvents(list);
  refreshPlayingHighlight();
}

function trackRowHtml(t, i) {
  const liked = state.favorites.has(t.id);
  const art = t.image ? `style="background-image:url('${t.image}')"` : '';
  return `
    <div class="track-row" data-id="${t.id}">
      <div class="idx">${i + 1}</div>
      <div class="thumb" ${art}></div>
      <div class="meta">
        <div class="t-name">${escapeHtml(t.name)}</div>
        <div class="t-artist">${escapeHtml(t.artist)}</div>
      </div>
      <div class="src-tag">${t.type === 'upload' ? 'Local' : 'Stream'}</div>
      <button class="row-like ${liked ? 'liked' : ''}" data-id="${t.id}" title="Like"><i class="${liked ? 'fa' : 'far'} fa-heart"></i></button>
      <div class="row-actions"><button class="row-more" data-id="${t.id}" title="More"><i class="fa fa-ellipsis-h"></i></button></div>
    </div>`;
}

function attachTrackRowEvents(list) {
  $$('.track-row').forEach(row => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('.row-like') || e.target.closest('.row-more')) return;
      const ids = list.map(t => t.id);
      startQueue(ids, ids.indexOf(row.dataset.id));
    });
  });
  $$('.row-like').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFavorite(btn.dataset.id);
  }));
  $$('.row-more').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const ctx = state.view.type === 'playlist' ? state.view.id : null;
    openTrackActions(btn.dataset.id, ctx);
  }));
}

function toggleFavorite(id) {
  if (state.favorites.has(id)) state.favorites.delete(id); else state.favorites.add(id);
  LS.set('wc_favorites', Array.from(state.favorites));
  render();
  if (currentTrack && currentTrack.id === id) updateLikeButton();
}

/* ------------------------------ track actions modal ------------------------ */
function openTrackActions(trackId, playlistContextId) {
  const t = findTrack(trackId);
  if (!t) return;
  const liked = state.favorites.has(trackId);
  const playlistRows = state.playlists.map(pl => {
    const has = pl.trackIds.includes(trackId);
    return `<div class="nav-item" data-toggle-playlist="${pl.id}"><i class="fa ${has ? 'fa-check-square' : 'fa-square'}"></i> ${escapeHtml(pl.name)}</div>`;
  }).join('') || `<div class="muted" style="padding:6px 10px;font-size:0.82rem;">No playlists yet.</div>`;

  openModal(`
    <h2>${escapeHtml(t.name)}</h2>
    <div class="nav-item" data-action="toggle-like"><i class="${liked ? 'fa' : 'far'} fa-heart"></i> ${liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}</div>
    <div class="nav-item" data-action="add-queue"><i class="fa fa-list"></i> Add to queue</div>
    <div class="playlists-header" style="margin-top:10px;"><span>Add to playlist</span></div>
    <div id="modal-playlist-rows">${playlistRows}</div>
    <div class="nav-item" data-action="new-playlist"><i class="fa fa-plus"></i> New playlist</div>
    ${playlistContextId ? `<div class="nav-item" data-action="remove-from-playlist" style="color:var(--danger);"><i class="fa fa-trash"></i> Remove from this playlist</div>` : ''}
    <div class="playlists-header" style="margin-top:10px;"><span>Track</span></div>
    <div class="nav-item" data-action="download"><i class="fa fa-download"></i> Download</div>
    <div class="nav-item" data-action="ringtone"><i class="fa fa-cut"></i> Trim &amp; export as ringtone</div>
    <div class="nav-item" data-action="delete-track" style="color:var(--danger);"><i class="fa fa-trash-alt"></i> Delete from library</div>
    <div class="modal-actions" style="margin-top:14px;"><button class="cancel-btn" data-close>Close</button></div>
  `);
  $('[data-close]').addEventListener('click', closeModal);
  $('[data-action="toggle-like"]').addEventListener('click', () => { toggleFavorite(trackId); closeModal(); });
  $('[data-action="add-queue"]').addEventListener('click', () => { addToQueue(trackId); closeModal(); });
  $('[data-action="download"]').addEventListener('click', () => { closeModal(); downloadTrack(t); });
  $('[data-action="ringtone"]').addEventListener('click', () => { closeModal(); openRingtoneModal(t); });
  $('[data-action="delete-track"]').addEventListener('click', () => { closeModal(); confirmDeleteTrack(trackId); });
  $('[data-action="new-playlist"]').addEventListener('click', () => {
    promptNewPlaylist((newId) => { togglePlaylistMembership(newId, trackId); openTrackActions(trackId, playlistContextId); });
  });
  const removeBtn = $('[data-action="remove-from-playlist"]');
  if (removeBtn) removeBtn.addEventListener('click', () => {
    const pl = state.playlists.find(p => p.id === playlistContextId);
    pl.trackIds = pl.trackIds.filter(id => id !== trackId);
    LS.set('wc_playlists', state.playlists);
    closeModal(); render();
  });
  $$('[data-toggle-playlist]').forEach(row => row.addEventListener('click', () => {
    togglePlaylistMembership(row.dataset.togglePlaylist, trackId);
    openTrackActions(trackId, playlistContextId);
  }));
}

function togglePlaylistMembership(playlistId, trackId) {
  const pl = state.playlists.find(p => p.id === playlistId);
  if (!pl) return;
  if (pl.trackIds.includes(trackId)) pl.trackIds = pl.trackIds.filter(id => id !== trackId);
  else pl.trackIds.push(trackId);
  LS.set('wc_playlists', state.playlists);
  render();
}

function confirmDeleteTrack(trackId) {
  const t = findTrack(trackId);
  if (!t) return;
  if (!confirm(`Delete "${t.name}" from your library? This removes it from all playlists and, if it's an uploaded file, from this browser's storage. This can't be undone.`)) return;
  deleteTrack(trackId);
}

async function deleteTrack(trackId) {
  const t = findTrack(trackId);
  if (!t) return;

  // If it's playing right now, stop and clear the player first.
  if (currentTrack && currentTrack.id === trackId) {
    pauseAudio();
    audioEl.removeAttribute('src'); audioEl.load();
    currentTrack = null;
    miniArt.style.backgroundImage = 'none';
    miniName.textContent = 'No track loaded';
    miniArtist.textContent = '—';
    seekSlider.value = 0; currTimeEl.textContent = '0:00'; totalTimeEl.textContent = '0:00';
    updateLikeButton();
  }

  // Remove from the queue, adjusting the current index if needed.
  const posInQueue = state.queue.indexOf(trackId);
  if (posInQueue !== -1) {
    state.queue.splice(posInQueue, 1);
    if (posInQueue < state.queueIndex) state.queueIndex -= 1;
    else if (posInQueue === state.queueIndex) state.queueIndex = -1;
  }

  state.playlists.forEach(pl => { pl.trackIds = pl.trackIds.filter(id => id !== trackId); });
  LS.set('wc_playlists', state.playlists);

  state.favorites.delete(trackId);
  LS.set('wc_favorites', Array.from(state.favorites));

  state.recent = state.recent.filter(id => id !== trackId);
  LS.set('wc_recent', state.recent);

  state.library = state.library.filter(x => x.id !== trackId);

  if (t.type === 'upload') {
    persistLibraryUploads();
    const url = objectUrlCache.get(trackId);
    if (url) { URL.revokeObjectURL(url); objectUrlCache.delete(trackId); }
    try { await IDB.delete(trackId); } catch { /* best effort */ }
  }

  render();
  renderQueue();
  toast(`Deleted "${t.name}"`);
}

/* ------------------------------ queue & playback ---------------------------- */
let currentTrack = null;

function startQueue(ids, startIndex) {
  state.queue = ids.slice();
  state.shuffleHistory = [];
  playQueueIndex(startIndex);
}

function addToQueue(id) {
  state.queue.push(id);
  renderQueue();
  toast('Added to queue');
}

async function playQueueIndex(index) {
  if (index < 0 || index >= state.queue.length) return;
  state.queueIndex = index;
  const track = findTrack(state.queue[index]);
  if (!track) return;
  await loadTrack(track);
  playAudio();
  renderQueue();
}

async function loadTrack(track) {
  currentTrack = track;
  try {
    audioEl.src = track.type === 'upload' ? await getUploadObjectUrl(track.id) : track.path;
  } catch (err) {
    toast(err.message || 'Could not load this track');
    return;
  }
  audioEl.load();
  miniArt.style.backgroundImage = track.image ? `url('${track.image}')` : 'none';
  miniName.textContent = track.name;
  miniArtist.textContent = track.artist;
  seekSlider.value = 0; currTimeEl.textContent = '0:00'; totalTimeEl.textContent = '0:00';
  updateLikeButton();
  pushRecent(track.id);
  refreshPlayingHighlight();
  ensureAudioGraph();
}

function pushRecent(id) {
  state.recent = [id, ...state.recent.filter(x => x !== id)].slice(0, 50);
  LS.set('wc_recent', state.recent);
  if (state.view.type === 'recent') render();
}

function updateLikeButton() {
  const liked = currentTrack && state.favorites.has(currentTrack.id);
  likeBtn.classList.toggle('liked', !!liked);
  likeBtn.innerHTML = `<i class="${liked ? 'fa' : 'far'} fa-heart"></i>`;
}
likeBtn.addEventListener('click', () => { if (currentTrack) toggleFavorite(currentTrack.id); });

function refreshPlayingHighlight() {
  $$('.track-row').forEach(row => row.classList.toggle('playing', currentTrack && row.dataset.id === currentTrack.id));
}

async function getUploadObjectUrl(id) {
  if (objectUrlCache.has(id)) return objectUrlCache.get(id);
  const blob = await IDB.get(id);
  if (!blob) throw new Error('This uploaded file is no longer available in this browser — please re-upload it.');
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(id, url);
  return url;
}

function playAudio() {
  audioEl.play().catch(() => { /* autoplay may be blocked before first gesture */ });
  isPlayingSet(true);
}
function pauseAudio() { audioEl.pause(); isPlayingSet(false); }
function isPlayingSet(playing) {
  playpauseBtn.innerHTML = playing ? '<i class="fa fa-pause"></i>' : '<i class="fa fa-play"></i>';
}

$('#playpause-btn').addEventListener('click', () => {
  if (!currentTrack) { if (state.queue.length) playQueueIndex(0); return; }
  if (audioEl.paused) playAudio(); else pauseAudio();
});

$('#next-btn').addEventListener('click', nextTrack);
$('#prev-btn').addEventListener('click', prevTrack);

function nextTrack() {
  if (!state.queue.length) return;
  if (state.shuffle) {
    if (state.queue.length === 1) { playQueueIndex(0); return; }
    let next;
    do { next = Math.floor(Math.random() * state.queue.length); } while (next === state.queueIndex);
    state.shuffleHistory.push(state.queueIndex);
    playQueueIndex(next);
    return;
  }
  if (state.queueIndex < state.queue.length - 1) playQueueIndex(state.queueIndex + 1);
  else if (state.repeat === 'all') playQueueIndex(0);
  else pauseAudio();
}

function prevTrack() {
  if (!state.queue.length) return;
  if (audioEl.currentTime > 3) { audioEl.currentTime = 0; return; }
  if (state.shuffle && state.shuffleHistory.length) { playQueueIndex(state.shuffleHistory.pop()); return; }
  if (state.queueIndex > 0) playQueueIndex(state.queueIndex - 1);
  else if (state.repeat === 'all') playQueueIndex(state.queue.length - 1);
}

audioEl.addEventListener('ended', () => {
  if (state.repeat === 'one') { audioEl.currentTime = 0; playAudio(); return; }
  nextTrack();
});

$('#shuffle-btn').addEventListener('click', (e) => {
  state.shuffle = !state.shuffle;
  e.currentTarget.classList.toggle('active-state', state.shuffle);
  toast(state.shuffle ? 'Shuffle on' : 'Shuffle off');
});

$('#repeat-btn').addEventListener('click', (e) => {
  state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
  e.currentTarget.classList.toggle('active-state', state.repeat !== 'off');
  e.currentTarget.innerHTML = state.repeat === 'one'
    ? '<i class="fa fa-redo"></i><span style="font-size:0.5em;font-weight:700;position:relative;left:-5px;top:4px;">1</span>'
    : '<i class="fa fa-redo"></i>';
  e.currentTarget.title = state.repeat === 'off' ? 'Repeat off' : state.repeat === 'all' ? 'Repeat all' : 'Repeat one';
  toast(e.currentTarget.title);
});

/* seek + volume */
seekSlider.addEventListener('mousedown', () => isSeeking = true);
seekSlider.addEventListener('touchstart', () => isSeeking = true);
seekSlider.addEventListener('input', () => {
  if (isFinite(audioEl.duration)) currTimeEl.textContent = fmtTime((seekSlider.value / 100) * audioEl.duration);
});
seekSlider.addEventListener('change', () => {
  if (isFinite(audioEl.duration)) audioEl.currentTime = (seekSlider.value / 100) * audioEl.duration;
  isSeeking = false;
});
volumeSlider.addEventListener('input', () => { audioEl.volume = volumeSlider.value / 100; });
audioEl.volume = volumeSlider.value / 100;

audioEl.addEventListener('loadedmetadata', () => { totalTimeEl.textContent = fmtTime(audioEl.duration); });
audioEl.addEventListener('timeupdate', () => {
  if (isSeeking || !isFinite(audioEl.duration)) return;
  seekSlider.value = (audioEl.currentTime / audioEl.duration) * 100;
  currTimeEl.textContent = fmtTime(audioEl.currentTime);
});
audioEl.addEventListener('play', () => isPlayingSet(true));
audioEl.addEventListener('pause', () => isPlayingSet(false));

/* ------------------------------ queue panel --------------------------------- */
$('#queue-toggle-btn').addEventListener('click', () => queuePanel.classList.toggle('hidden'));
$('#close-queue').addEventListener('click', () => queuePanel.classList.add('hidden'));

function renderQueue() {
  if (!state.queue.length) { queueList.innerHTML = `<div class="empty-state">Queue is empty.</div>`; return; }
  queueList.innerHTML = state.queue.map((id, i) => {
    const t = findTrack(id);
    if (!t) return '';
    const art = t.image ? `style="background-image:url('${t.image}')"` : '';
    return `<li class="queue-item ${i === state.queueIndex ? 'current' : ''}" data-index="${i}">
      <div class="thumb" ${art}></div>
      <div class="meta"><div>${escapeHtml(t.name)}</div><div class="muted">${escapeHtml(t.artist)}</div></div>
    </li>`;
  }).join('');
  $$('.queue-item', queueList).forEach(li => li.addEventListener('click', () => playQueueIndex(Number(li.dataset.index))));
}

/* ------------------------------ waveform visualizer -------------------------- */
// Earlier versions routed audio through a Web Audio AnalyserNode for a
// reactive waveform. That requires an AudioContext to be resumed at exactly
// the right moment, and getting it wrong silently mutes all playback — which
// is worse than not having real spectrum data. So this is a lightweight
// animation instead: it reacts to play/pause state, not the actual audio
// graph, and never touches how the <audio> element outputs sound.
const waveCanvas = $('#wave-canvas');
const waveCtx = waveCanvas.getContext('2d');

function ensureAudioGraph() {
  requestAnimationFrame(drawWave);
}

function drawWave() {
  requestAnimationFrame(drawWave);
  const w = waveCanvas.width, h = waveCanvas.height;
  waveCtx.clearRect(0, 0, w, h);
  const bars = 12;
  const barW = w / bars - 2;
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffb454';
  waveCtx.fillStyle = accent;

  const values = !audioEl.paused
    ? Array.from({ length: bars }, () => 0.25 + Math.random() * 0.5)
    : Array.from({ length: bars }, () => 0.08);

  values.forEach((v, i) => {
    const barH = Math.max(2, v * h);
    waveCtx.fillRect(i * (barW + 2), h - barH, barW, barH);
  });
}

/* ------------------------------ uploads --------------------------------- */
$('#upload-btn').addEventListener('click', () => $('#file-input').click());
$('#file-input').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  for (const file of files) {
    const id = 'up-' + uid();
    try {
      await IDB.put(id, file);
    } catch {
      toast(`Couldn't store "${file.name}" — your browser storage may be full.`);
      continue;
    }
    const url = URL.createObjectURL(file);
    objectUrlCache.set(id, url);
    const name = file.name.replace(/\.[^.]+$/, '');
    const track = { id, type: 'upload', name, artist: 'Your files', image: null, fileName: file.name };
    state.library.push(track);
  }
  persistLibraryUploads();
  e.target.value = '';
  toast(`Added ${files.length} file${files.length > 1 ? 's' : ''} to your library`);
  render();
});

/* ------------------------------ download --------------------------------- */
async function downloadTrack(track) {
  try {
    let blobUrl, filename;
    if (track.type === 'upload') {
      blobUrl = await getUploadObjectUrl(track.id);
      filename = track.fileName || `${track.name}.audio`;
    } else {
      toast('Preparing download…');
      const res = await fetch(track.path, { mode: 'cors' });
      if (!res.ok) throw new Error('fetch failed');
      const blob = await res.blob();
      blobUrl = URL.createObjectURL(blob);
      filename = `${track.name}.mp3`;
    }
    const a = document.createElement('a');
    a.href = blobUrl; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  } catch (err) {
    toast("Can't download this track directly — its source doesn't allow it. Opening it in a new tab instead.");
    window.open(track.path, '_blank');
  }
}
$('#download-btn').addEventListener('click', () => { if (currentTrack) downloadTrack(currentTrack); else toast('Play a track first'); });

/* ------------------------------ ringtone trim & export ------------------------ */
$('#ringtone-btn').addEventListener('click', () => { if (currentTrack) openRingtoneModal(currentTrack); else toast('Play a track first'); });

function openRingtoneModal(track) {
  const dur = isFinite(audioEl.duration) && currentTrack && currentTrack.id === track.id ? audioEl.duration : 30;
  const defaultEnd = Math.min(30, dur);
  openModal(`
    <h2>Trim &amp; export</h2>
    <p class="muted" style="font-size:0.85rem;">
      Browsers can't set a phone's ringtone directly — no website can. This trims the clip
      and downloads it as a file; set it as your ringtone yourself from your phone's sound settings.
    </p>
    <div class="trim-row">
      <label>Start: <span id="trim-start-val">0:00</span></label>
      <input type="range" id="trim-start" min="0" max="${Math.floor(dur)}" value="0">
    </div>
    <div class="trim-row">
      <label>End: <span id="trim-end-val">${fmtTime(defaultEnd)}</span></label>
      <input type="range" id="trim-end" min="0" max="${Math.floor(dur)}" value="${Math.floor(defaultEnd)}">
    </div>
    <div class="modal-actions">
      <button class="cancel-btn" data-close>Cancel</button>
      <button class="confirm-btn" id="export-ringtone-btn">Export clip</button>
    </div>
  `);
  $('[data-close]').addEventListener('click', closeModal);
  const startSlider = $('#trim-start'), endSlider = $('#trim-end');
  startSlider.addEventListener('input', () => { $('#trim-start-val').textContent = fmtTime(+startSlider.value); });
  endSlider.addEventListener('input', () => { $('#trim-end-val').textContent = fmtTime(+endSlider.value); });
  $('#export-ringtone-btn').addEventListener('click', async () => {
    const start = +startSlider.value, end = +endSlider.value;
    if (end <= start) { toast('End must be after start'); return; }
    closeModal();
    exportRingtone(track, start, end);
  });
}

async function exportRingtone(track, start, end) {
  toast('Preparing your clip…');
  try {
    let arrayBuffer;
    if (track.type === 'upload') {
      const blob = await IDB.get(track.id);
      arrayBuffer = await blob.arrayBuffer();
    } else {
      const res = await fetch(track.path, { mode: 'cors' });
      if (!res.ok) throw new Error('fetch failed');
      arrayBuffer = await res.arrayBuffer();
    }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buffer = await ctx.decodeAudioData(arrayBuffer);
    const sampleRate = buffer.sampleRate;
    const startFrame = Math.floor(start * sampleRate);
    const endFrame = Math.min(buffer.length, Math.floor(end * sampleRate));
    const frameCount = endFrame - startFrame;
    const trimmed = ctx.createBuffer(buffer.numberOfChannels, frameCount, sampleRate);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      trimmed.copyToChannel(buffer.getChannelData(ch).subarray(startFrame, endFrame), ch);
    }
    const wavBlob = bufferToWav(trimmed);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(wavBlob);
    a.download = `${track.name} (ringtone clip).wav`;
    document.body.appendChild(a); a.click(); a.remove();
    toast('Clip downloaded — set it as your ringtone from your phone\u2019s sound settings.');
  } catch (err) {
    toast("Can't export this track — its source doesn't allow reading the audio data. Try this with an uploaded file instead.");
  }
}

function bufferToWav(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const frameCount = buffer.length;
  const dataSize = frameCount * blockAlign;
  const arr = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arr);

  function writeStr(offset, str) { for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i)); }

  writeStr(0, 'RIFF'); view.setUint32(4, 36 + dataSize, true); writeStr(8, 'WAVE');
  writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); writeStr(36, 'data'); view.setUint32(40, dataSize, true);

  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) channels.push(buffer.getChannelData(ch));
  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arr], { type: 'audio/wav' });
}

/* ------------------------------ boot ------------------------------------- */
applyTheme();
initOnboarding();
render();
renderQueue();
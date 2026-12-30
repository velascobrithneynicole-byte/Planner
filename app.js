/* ============================================================
   FIREBASE INITIALIZATION & CLOUD SYNC
============================================================ */
let fbApp = null;
let fbAuth = null;
let fbDb = null;
let fbUser = null;
let fbUnsubscribe = null;
let fbSaveTimer = null;
let isApplyingRemoteState = false;

const APP_ID = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

function getUserStateDocRef(uid) {
  const { doc } = window.__FIREBASE_BRIDGE__;
  return doc(fbDb, 'artifacts', APP_ID, 'users', uid, 'planner', 'state');
}

function scheduleCloudSave() {
  if (!fbUser || !fbDb || isApplyingRemoteState) return;
  clearTimeout(fbSaveTimer);
  fbSaveTimer = setTimeout(async () => {
    try {
      const { setDoc } = window.__FIREBASE_BRIDGE__;
      const ref = getUserStateDocRef(fbUser.uid);
      await setDoc(ref, { payload: JSON.stringify(state), updatedAt: Date.now() }, { merge: true });
    } catch (err) {
      // Silent retry on next edit if offline
    }
  }, 400);
}

async function initFirebaseSync() {
  const bridge = window.__FIREBASE_BRIDGE__;
  if (!bridge) {
    // Module script may still be initializing; retry shortly
    setTimeout(initFirebaseSync, 150);
    return;
  }

  let firebaseConfig = {
    apiKey: "AIzaSyDOOxtP_L2KD0ubNtIbku3mgjVVyQaQ_sU",
    authDomain: "life-planner-36a0e.firebaseapp.com",
    projectId: "life-planner-36a0e",
    storageBucket: "life-planner-36a0e.firebasestorage.app",
    messagingSenderId: "1044735512416",
    appId: "1:1044735512416:web:de79a10e185a8d13d2d805",
    measurementId: "G-D9K46B4X1K"
  };

  try {
    if (typeof __firebase_config !== 'undefined' && __firebase_config) {
      firebaseConfig = JSON.parse(__firebase_config);
    }
  } catch (err) {
    // Keep personal firebaseConfig above
  }

  if (!firebaseConfig) {
    return;
  }

  try {
    fbApp = bridge.initializeApp(firebaseConfig);
    fbDb = bridge.getFirestore(fbApp);
    fbAuth = bridge.getAuth(fbApp);

    // Listen for real Google Sign-In state changes
    bridge.onAuthStateChanged(fbAuth, (user) => {
      if (fbUnsubscribe) {
        fbUnsubscribe();
        fbUnsubscribe = null;
      }

      fbUser = user || null;
      if (!fbUser) return;

      if (fbUser.email) {
        state.auth = {
          ...(state.auth || {}),
          email: fbUser.email,
          signedIn: true,
        };
        if (!state.profile.name && fbUser.displayName) {
          state.profile.name = fbUser.displayName;
        }
      }

      const docRef = getUserStateDocRef(fbUser.uid);

      // Subscribe to real-time updates for this user's Google account
      fbUnsubscribe = bridge.onSnapshot(
        docRef,
        (snap) => {
          if (!snap.exists()) {
            scheduleCloudSave();
            checkOnboarding();
            render();
            return;
          }
          const data = snap.data();
          if (!data || !data.payload) return;
          try {
            const parsed = JSON.parse(data.payload);
            const base = createEmptyState();
            isApplyingRemoteState = true;
            state = {
              ...base,
              ...parsed,
              auth: {
                ...base.auth,
                ...(parsed.auth || {}),
                email: fbUser.email || (parsed.auth && parsed.auth.email) || '',
                signedIn: true,
              },
              profile: { ...base.profile, ...(parsed.profile || {}) },
              settings: { ...base.settings, ...(parsed.settings || {}) },
              health: {
                waterLogs: (parsed.health && parsed.health.waterLogs) || {},
                sleepLogs: (parsed.health && parsed.health.sleepLogs) || {},
                stepsLogs: (parsed.health && parsed.health.stepsLogs) || {},
              },
            };
            applyTheme();
            checkOnboarding();
            render();
            isApplyingRemoteState = false;
          } catch (err) {
            isApplyingRemoteState = false;
          }
        },
        (err) => {
          showToast('Cloud sync paused. Check your connection.');
        }
      );
    });

    // If running inside the preview sandbox with a custom token, sign in automatically
    if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token && !fbAuth.currentUser) {
      await bridge.signInWithCustomToken(fbAuth, __initial_auth_token);
    }
  } catch (err) {
    showToast('Could not connect to cloud sync.');
  }
}

async function signInWithGoogle() {
  const bridge = window.__FIREBASE_BRIDGE__;
  if (!bridge || !fbAuth) {
    showToast('Firebase is still loading. Try again in a moment.');
    return;
  }
  const errEl = document.getElementById('auth-error');
  if (errEl) errEl.classList.add('hidden');

  try {
    const provider = new bridge.GoogleAuthProvider();
    const result = await bridge.signInWithPopup(fbAuth, provider);
    if (result && result.user) {
      state.auth = {
        ...(state.auth || {}),
        email: result.user.email || '',
        signedIn: true,
      };
      if (!state.profile.name && result.user.displayName) {
        state.profile.name = result.user.displayName;
      }
      saveState();
      checkOnboarding();
      render();
      showToast(`Signed in as ${result.user.email || 'Google user'}`);
    }
  } catch (err) {
    if (errEl) {
      errEl.textContent = err && err.message ? err.message : 'Google sign-in failed. Please try again.';
      errEl.classList.remove('hidden');
    } else {
      showToast('Google sign-in failed.');
    }
  }
}

/* Constants & helpers */
const STORAGE_KEY = 'planner_2027_state_v1';
const WATER_GOAL = 8;
const STEPS_GOAL = 8000;
const SLEEP_MIN = 4;
const SLEEP_MAX = 12;
const SLEEP_GOAL = 8;

const NAV_ITEMS = [
  { id: 'today', label: 'Today', icon: 'M12 3v1m0 16v1m8.66-10h-1M4.34 12h-1m15.07 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M12 8a4 4 0 100 8 4 4 0 000-8z' },
  { id: 'calendar', label: 'Calendar', icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
  { id: 'health', label: 'Health', icon: 'M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z' },
  { id: 'goals', label: 'Goals', icon: 'M13 10V3L4 14h7v7l9-11h-7z' },
  { id: 'vision', label: 'Vision board', icon: 'M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z' },
  { id: 'dots', label: 'Year in dots', icon: 'M4 6h.01M8 6h.01M12 6h.01M16 6h.01M20 6h.01M4 12h.01M8 12h.01M12 12h.01M16 12h.01M20 12h.01M4 18h.01M8 18h.01M12 18h.01M16 18h.01M20 18h.01' },
  { id: 'reset', label: 'Monthly reset', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' },
  { id: 'settings', label: 'Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065zM15 12a3 3 0 11-6 0 3 3 0 016 0z' },
];

const MOODS = [
  { id: 'radiant', label: 'Great', emoji: '✨', color: '#6366f1', soft: 'rgba(99, 102, 241, 0.16)' },
  { id: 'calm', label: 'Calm', emoji: '🌿', color: '#38bdf8', soft: 'rgba(56, 189, 248, 0.18)' },
  { id: 'okay', label: 'Okay', emoji: '☁️', color: '#a78bfa', soft: 'rgba(167, 139, 250, 0.18)' },
  { id: 'tired', label: 'Tired', emoji: '🌙', color: '#64748b', soft: 'rgba(100, 116, 139, 0.18)' },
  { id: 'low', label: 'Low', emoji: '💜', color: '#c084fc', soft: 'rgba(192, 132, 252, 0.2)' },
];

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function getCurrentYear() {
  return new Date().getFullYear();
}

function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getDateKeyDaysAgo(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDisplayDate(d = new Date()) {
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function getGreetingPrefix() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function uid() {
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function escapeHTML(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function createEmptyState() {
  return {
    auth: { email: '', password: '', signedIn: false },
    profile: { name: '', word2027: '' },
    todos: [],
    habits: [],
    moods: {},
    journals: {},
    events: {},
    goals: [],
    vision: [],
    health: { waterLogs: {}, sleepLogs: {}, stepsLogs: {} },
    settings: {
      darkMode: false,
      remindersEnabled: false,
      reminderTime: '09:00',
      lastReminderDate: '',
    },
    monthlyResets: {},
    lastMonthlyReportSent: '',
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    const base = createEmptyState();
    return {
      ...base,
      ...parsed,
      auth: { ...base.auth, ...(parsed.auth || {}) },
      profile: { ...base.profile, ...(parsed.profile || {}) },
      settings: { ...base.settings, ...(parsed.settings || {}) },
      health: {
        waterLogs: (parsed.health && parsed.health.waterLogs) || {},
        sleepLogs: (parsed.health && parsed.health.sleepLogs) || {},
        stepsLogs: (parsed.health && parsed.health.stepsLogs) || {},
      },
    };
  } catch (err) {
    return createEmptyState();
  }
}

let state = loadState();
let currentView = 'today';
let lastActiveDate = getTodayKey();
let calendarYear = new Date().getFullYear();
let calendarMonth = new Date().getMonth();

function applyTheme() {
  document.body.classList.toggle('dark-mode', !!(state.settings && state.settings.darkMode));
}

function getNotificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

async function requestNotificationPermission() {
  if (typeof Notification === 'undefined') {
    showToast('Notifications are not supported in this browser.');
    return false;
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showToast('Notifications enabled!');
      return true;
    }
    showToast('Notification permission denied in browser settings.');
    return false;
  } catch (err) {
    showToast('Could not request notification permission.');
    return false;
  }
}

function sendBrowserNotification(title, body) {
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
      return true;
    } catch (err) {
      return false;
    }
  }
  return false;
}

function checkDailyReminder() {
  if (!state.settings || !state.settings.remindersEnabled) return;
  if (getNotificationPermission() !== 'granted') return;
  const now = new Date();
  const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const todayKey = getTodayKey();
  if (currentHHMM === state.settings.reminderTime && state.settings.lastReminderDate !== todayKey) {
    state.settings.lastReminderDate = todayKey;
    saveState();
    const openTodos = state.todos.filter(t => !t.done).length;
    const openHabits = state.habits.filter(h => !(h.completedDates && h.completedDates[todayKey])).length;
    sendBrowserNotification(
      `${getCurrentYear()} Life Planner Reminder`,
      `Hi ${state.profile.name || 'there'}! You have ${openHabits} habit(s) and ${openTodos} task(s) left for today.`
    );
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    showToast('Could not save changes to this browser.');
  }
  scheduleCloudSave();
}

/* Water helpers (two-way synced between Today & Health) */
function getTodayWater() {
  const k = getTodayKey();
  const val = Number(state.health.waterLogs[k] || 0);
  return Math.max(0, Math.min(WATER_GOAL, isNaN(val) ? 0 : val));
}

function setWaterCount(delta) {
  const k = getTodayKey();
  const next = Math.max(0, Math.min(WATER_GOAL, getTodayWater() + delta));
  state.health.waterLogs[k] = next;
  saveState();
  render();
  if (delta > 0 && next === WATER_GOAL) {
    showToast('Daily water goal reached! 8 / 8');
  }
}

function resetWater() {
  const k = getTodayKey();
  state.health.waterLogs[k] = 0;
  saveState();
  render();
}

/* Sleep helpers */
function getTodaySleep() {
  const k = getTodayKey();
  const val = state.health.sleepLogs[k];
  if (val === undefined || val === null || isNaN(Number(val))) return 0;
  return Math.max(0, Math.min(SLEEP_MAX, Number(val)));
}

function setTodaySleep(hours) {
  const k = getTodayKey();
  const clamped = Math.max(SLEEP_MIN, Math.min(SLEEP_MAX, Math.round(hours * 2) / 2));
  state.health.sleepLogs[k] = clamped;
  saveState();
}

/* Steps helpers */
function getTodaySteps() {
  const k = getTodayKey();
  const val = Number(state.health.stepsLogs[k] || 0);
  return Math.max(0, isNaN(val) ? 0 : val);
}

function addSteps(amount) {
  const k = getTodayKey();
  state.health.stepsLogs[k] = Math.max(0, getTodaySteps() + amount);
  saveState();
  render();
}

function resetSteps() {
  const k = getTodayKey();
  state.health.stepsLogs[k] = 0;
  saveState();
  render();
}

/* Tall tapered SVG Water Glass with striped straw, lemon slice & animated liquid */
function buildWaterGlassSVG(count) {
  const pct = Math.max(0, Math.min(1, count / WATER_GOAL));
  const translateY = Math.round((1 - pct) * 108);
  const gradId = 'wg_' + Math.random().toString(36).slice(2, 7);
  const clipId = 'wc_' + Math.random().toString(36).slice(2, 7);

  return `
    <svg viewBox="0 0 140 175" class="water-glass-svg w-28 h-36 mx-auto drop-shadow-sm" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#93c5fd" stop-opacity="0.92"/>
          <stop offset="55%" stop-color="#60a5fa" stop-opacity="0.92"/>
          <stop offset="100%" stop-color="#818cf8" stop-opacity="0.95"/>
        </linearGradient>
        <clipPath id="${clipId}">
          <polygon points="34,42 106,42 96,156 44,156"/>
        </clipPath>
      </defs>
      <ellipse cx="70" cy="161" rx="34" ry="5" fill="rgba(79,70,229,0.12)"/>
      <g transform="rotate(14 82 65)">
        <rect x="78" y="8" width="9" height="120" rx="4" fill="#ffffff" stroke="rgba(148,163,184,0.35)" stroke-width="0.8"/>
        <path d="M78 22 L87 18 L87 26 L78 30 Z M78 38 L87 34 L87 42 L78 46 Z M78 54 L87 50 L87 58 L78 62 Z M78 70 L87 66 L87 74 L78 78 Z M78 86 L87 82 L87 90 L78 94 Z M78 102 L87 98 L87 106 L78 110 Z" fill="#a78bfa" opacity="0.72"/>
      </g>
      <polygon points="31,39 109,39 98,159 42,159" fill="rgba(255,255,255,0.45)"/>
      <g clip-path="url(#${clipId})">
        <g class="water-liquid" style="transform: translateY(${translateY}px);">
          <path class="water-wave" d="M18 46 Q42 38 66 46 T114 46 T140 46 L140 165 L18 165 Z" fill="url(#${gradId})"/>
          ${count > 0 ? `
            <rect x="48" y="68" width="16" height="14" rx="4" transform="rotate(-12 56 75)" fill="rgba(255,255,255,0.52)"/>
            <rect x="72" y="82" width="15" height="13" rx="4" transform="rotate(14 79 88)" fill="rgba(255,255,255,0.45)"/>
          ` : ''}
          ${count >= 4 ? `<circle cx="62" cy="118" r="2.5" fill="rgba(255,255,255,0.55)"/>` : ''}
          ${count >= 6 ? `<circle cx="80" cy="108" r="2" fill="rgba(255,255,255,0.5)"/>` : ''}
        </g>
      </g>
      <polygon points="31,39 109,39 98,159 42,159" fill="none" stroke="rgba(255,255,255,0.95)" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M41 48 L48 148" stroke="rgba(255,255,255,0.75)" stroke-width="4" stroke-linecap="round"/>
      <g transform="translate(107, 41)">
        <circle r="15" fill="#fde68a" stroke="#ffffff" stroke-width="1.5"/>
        <circle r="11" fill="#fef3c7"/>
        <path d="M0 -10 L0 10 M-10 0 L10 0 M-7 -7 L7 7 M-7 7 L7 -7" stroke="#f59e0b" stroke-width="1.2" opacity="0.65"/>
      </g>
    </svg>
  `;
}

/* ============================================================
   CORE UI HELPERS, MODALS, NAVIGATION & ONBOARDING
============================================================ */
let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById('toast');
  const text = document.getElementById('toast-text');
  if (!toast || !text) return;
  text.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 2800);
}

function openModal(innerHTML, onMount) {
  const modal = document.getElementById('custom-modal');
  const body = document.getElementById('custom-modal-body');
  if (!modal || !body) return;
  body.innerHTML = innerHTML;
  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const close = () => {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    body.innerHTML = '';
  };

  const onBackdrop = (e) => {
    if (e.target === modal) {
      modal.removeEventListener('click', onBackdrop);
      close();
    }
  };
  modal.addEventListener('click', onBackdrop);

  if (typeof onMount === 'function') {
    onMount(body, () => {
      modal.removeEventListener('click', onBackdrop);
      close();
    });
  }
}

function openEditPrompt(title, currentValue, onSave) {
  openModal(`
    <h3 class="font-serif text-xl font-semibold text-ink mb-4">${escapeHTML(title)}</h3>
    <form id="edit-prompt-form" class="space-y-4">
      <input id="edit-prompt-input" type="text" required value="${escapeHTML(currentValue)}"
        class="w-full px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
      <div class="flex justify-end gap-2">
        <button id="edit-prompt-cancel" type="button" class="px-4 py-2 rounded-xl bg-white/80 text-xs font-semibold text-slate-600">Cancel</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-xs font-semibold">Save</button>
      </div>
    </form>
  `, (body, close) => {
    const input = body.querySelector('#edit-prompt-input');
    input.focus();
    input.select();
    body.querySelector('#edit-prompt-cancel').addEventListener('click', close);
    body.querySelector('#edit-prompt-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      close();
      onSave(val);
    });
  });
}

function closeMobileDrawer() {
  document.getElementById('sidebar')?.classList.add('-translate-x-full');
  document.getElementById('mobile-backdrop')?.classList.add('hidden');
}

function openMobileDrawer() {
  document.getElementById('sidebar')?.classList.remove('-translate-x-full');
  document.getElementById('mobile-backdrop')?.classList.remove('hidden');
}

document.getElementById('mobile-menu-btn')?.addEventListener('click', openMobileDrawer);
document.getElementById('mobile-close-btn')?.addEventListener('click', closeMobileDrawer);
document.getElementById('mobile-backdrop')?.addEventListener('click', closeMobileDrawer);

function checkOnboarding() {
  const authModal = document.getElementById('auth-modal');
  const modal = document.getElementById('onboarding-modal');
  if (!authModal || !modal) return;

  const needsAuth = !state.auth || !state.auth.signedIn || !state.auth.email;
  if (needsAuth) {
    authModal.classList.remove('hidden');
    authModal.classList.add('flex');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    const title = document.getElementById('auth-title');
    const sub = document.getElementById('auth-subtitle');
    const submitBtn = document.getElementById('auth-submit-btn');
    if (state.auth && state.auth.email) {
      title.textContent = 'Welcome back';
      sub.textContent = `Sign in with your email and password to open your ${getCurrentYear()} planner.`;
      submitBtn.textContent = 'Sign in';
      document.getElementById('auth-email').value = state.auth.email;
    } else {
      title.textContent = 'Create your account';
      sub.textContent = `Enter your email and password before setting up your name and ${getCurrentYear()} word.`;
      submitBtn.textContent = 'Continue';
    }
    return;
  }

  authModal.classList.add('hidden');
  authModal.classList.remove('flex');

  const obTitle = document.getElementById('ob-title');
  const obWordLabel = document.getElementById('ob-word-label');
  const obSubmitBtn = document.getElementById('ob-submit-btn');
  if (obTitle) obTitle.textContent = `Welcome to ${getCurrentYear()}`;
  if (obWordLabel) obWordLabel.textContent = `Your Word for ${getCurrentYear()}`;
  if (obSubmitBtn) obSubmitBtn.textContent = `Start My ${getCurrentYear()} Planner`;

  const needsSetup = !state.profile.name.trim() || !state.profile.word2027.trim();
  if (needsSetup) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  } else {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

document.getElementById('auth-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim().toLowerCase();
  const password = document.getElementById('auth-password').value;
  const errEl = document.getElementById('auth-error');
  errEl.classList.add('hidden');

  if (!email || !password) return;

  if (state.auth && state.auth.email) {
    if (email !== state.auth.email.toLowerCase() || password !== state.auth.password) {
      errEl.textContent = 'Email or password does not match. Use "Forgot password?" to reset.';
      errEl.classList.remove('hidden');
      return;
    }
    state.auth.signedIn = true;
  } else {
    state.auth = { email, password, signedIn: true };
  }

  saveState();
  document.getElementById('auth-password').value = '';
  checkOnboarding();
  render();
  showToast(state.profile.name ? `Signed in as ${email}` : 'Account saved! Now tell us your name.');
});
document.getElementById('google-signin-btn')?.addEventListener('click', signInWithGoogle);

document.getElementById('auth-forgot-btn')?.addEventListener('click', () => {
  document.getElementById('auth-recovery-box')?.classList.toggle('hidden');
});
document.getElementById('auth-recovery-cancel')?.addEventListener('click', () => {
  document.getElementById('auth-recovery-box')?.classList.add('hidden');
});
document.getElementById('auth-recovery-save')?.addEventListener('click', () => {
  const email = document.getElementById('auth-email').value.trim().toLowerCase();
  const newPw = document.getElementById('auth-recovery-newpw').value;
  if (!email) { showToast('Enter your email first.'); return; }
  if (!newPw || newPw.length < 4) { showToast('Password must be at least 4 characters.'); return; }
  state.auth = { email, password: newPw, signedIn: true };
  saveState();
  document.getElementById('auth-recovery-box')?.classList.add('hidden');
  document.getElementById('auth-recovery-newpw').value = '';
  checkOnboarding();
  render();
  showToast('Password updated and signed in!');
});
document.getElementById('auth-recovery-mailto')?.addEventListener('click', () => {
  const email = (document.getElementById('auth-email').value.trim() || state.auth?.email || '');
  if (!email) { showToast('Enter your email address first.'); return; }
  const subject = encodeURIComponent(`${getCurrentYear()} Life Planner — Password Reminder`);
  const body = encodeURIComponent(
    state.auth && state.auth.password
      ? `Hi,\n\nHere is your saved password reminder for your ${getCurrentYear()} Life Planner:\nEmail: ${email}\nPassword: ${state.auth.password}\n\nKeep this email safe!`
      : `Hi,\n\nYou requested a password reminder for ${email}, but no password has been saved on this device yet.`
  );
  window.location.href = `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${body}`;
});

function buildMonthlyDocumentHTML(year, monthIndex) {
  const mPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  const mName = MONTH_NAMES[monthIndex];
  const moodMap = Object.fromEntries(MOODS.map(m => [m.id, m]));

  const monthMoods = Object.entries(state.moods).filter(([k]) => k.startsWith(mPrefix)).sort();
  const monthJournals = Object.entries(state.journals).filter(([k, v]) => k.startsWith(mPrefix) && v.trim()).sort();
  const monthEvents = Object.entries(state.events).filter(([k]) => k.startsWith(mPrefix)).sort();
  const monthWater = Object.entries(state.health.waterLogs).filter(([k]) => k.startsWith(mPrefix)).sort();
  const monthSleep = Object.entries(state.health.sleepLogs).filter(([k]) => k.startsWith(mPrefix)).sort();
  const monthSteps = Object.entries(state.health.stepsLogs).filter(([k]) => k.startsWith(mPrefix)).sort();
  const reset = state.monthlyResets[mPrefix] || {};

  const avgWater = monthWater.length ? (monthWater.reduce((s, [, v]) => s + Number(v || 0), 0) / monthWater.length).toFixed(1) : '0';
  const avgSleep = monthSleep.length ? (monthSleep.reduce((s, [, v]) => s + Number(v || 0), 0) / monthSleep.length).toFixed(1) : '0';
  const totalSteps = monthSteps.reduce((s, [, v]) => s + Number(v || 0), 0).toLocaleString();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${escapeHTML(mName)} ${year} — ${year} Life Planner Report</title>
<style>
  body { font-family: Georgia, serif; color: #1e293b; max-width: 780px; margin: 32px auto; padding: 0 24px; line-height: 1.6; background: #f8fafc; }
  .sheet { background: #fff; border-radius: 20px; padding: 36px; box-shadow: 0 12px 30px rgba(79,70,229,0.08); border: 1px solid #e2e8f0; }
  h1 { margin: 0 0 4px; font-size: 32px; color: #1e293b; }
  .sub { font-family: system-ui, sans-serif; font-size: 13px; color: #64748b; margin-bottom: 24px; }
  h2 { font-size: 20px; border-bottom: 2px solid #e0e7ff; padding-bottom: 6px; margin-top: 28px; color: #312e81; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; font-family: system-ui, sans-serif; }
  .stat { background: #eff6ff; border-radius: 12px; padding: 14px; text-align: center; }
  .stat b { display: block; font-size: 22px; color: #1e293b; }
  .stat span { font-size: 12px; color: #64748b; }
  ul { font-family: system-ui, sans-serif; font-size: 14px; padding-left: 20px; }
  p.note { font-family: system-ui, sans-serif; font-size: 14px; background: #f5f3ff; padding: 12px 16px; border-radius: 12px; }
  @media print { body { background: #fff; margin: 0; } .sheet { box-shadow: none; border: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <h1>${escapeHTML(mName)} ${year} Summary</h1>
    <div class="sub">Prepared for ${escapeHTML(state.profile.name || 'You')} (${escapeHTML(state.auth?.email || '')}) · Word for ${year}: <em>${escapeHTML(state.profile.word2027 || '')}</em></div>
    <h2>Health Snapshot</h2>
    <div class="grid">
      <div class="stat"><b>${avgWater} / 8</b><span>Avg glasses / day</span></div>
      <div class="stat"><b>${avgSleep}h</b><span>Avg sleep / night</span></div>
      <div class="stat"><b>${totalSteps}</b><span>Total steps logged</span></div>
    </div>
    <h2>Goals Progress</h2>
    ${state.goals.length ? `<ul>${state.goals.map(g => `<li><b>${escapeHTML(g.title)}</b> — ${g.progress}%</li>`).join('')}</ul>` : '<p class="note">No goals logged.</p>'}
    <h2>Calendar Plans (${monthEvents.reduce((n, [, arr]) => n + arr.length, 0)})</h2>
    ${monthEvents.length ? `<ul>${monthEvents.map(([d, arr]) => `<li><b>${d}:</b> ${arr.map(e => escapeHTML(e.title)).join(', ')}</li>`).join('')}</ul>` : '<p class="note">No calendar plans this month.</p>'}
    <h2>Mood Log (${monthMoods.length} days)</h2>
    ${monthMoods.length ? `<ul>${monthMoods.map(([d, mId]) => `<li><b>${d}:</b> ${moodMap[mId]?.emoji || ''} ${moodMap[mId]?.label || mId}</li>`).join('')}</ul>` : '<p class="note">No moods recorded this month.</p>'}
    <h2>Daily Notes</h2>
    ${monthJournals.length ? monthJournals.map(([d, txt]) => `<p class="note"><b>${d}</b><br/>${escapeHTML(txt)}</p>`).join('') : '<p class="note">No journal notes written this month.</p>'}
    <h2>Monthly Reset Reflection</h2>
    ${(reset.wins || reset.letGo || reset.focus)
      ? `<p class="note"><b>Wins:</b> ${escapeHTML(reset.wins || '—')}<br/><b>Letting go:</b> ${escapeHTML(reset.letGo || '—')}<br/><b>Focus next month:</b> ${escapeHTML(reset.focus || '—')}</p>`
      : '<p class="note">No monthly reset saved for this month.</p>'}
  </div>
</body>
</html>`;
}

function exportMonthlyDocument(year, monthIndex, openMailDraft = false) {
  const mName = MONTH_NAMES[monthIndex];
  const docHTML = buildMonthlyDocumentHTML(year, monthIndex);
  const blob = new Blob([docHTML], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${year}-Planner-Report-${mName}.html`;
  a.click();
  URL.revokeObjectURL(url);

  if (openMailDraft && state.auth?.email) {
    const subject = encodeURIComponent(`${mName} ${year} — My ${year} Life Planner Report`);
    const body = encodeURIComponent(
      `Hi ${state.profile.name || ''},\n\nAttached is your ${mName} ${year} Life Planner summary document (saved to your Downloads folder as ${year}-Planner-Report-${mName}.html).\n\nWord for ${year}: ${state.profile.word2027 || ''}`
    );
    window.location.href = `mailto:${encodeURIComponent(state.auth.email)}?subject=${subject}&body=${body}`;
  }
  showToast(`${mName} ${year} report document downloaded`);
}

function checkEndOfMonthReport() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const mKey = `${y}-${String(m + 1).padStart(2, '0')}`;
  if (now.getDate() === lastDay && state.lastMonthlyReportSent !== mKey && state.auth?.email) {
    state.lastMonthlyReportSent = mKey;
    saveState();
    exportMonthlyDocument(y, m, false);
    showToast(`Last day of ${MONTH_NAMES[m]} — monthly document report downloaded!`);
  }
}

document.getElementById('onboarding-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = document.getElementById('ob-name').value.trim();
  const word = document.getElementById('ob-word').value.trim();
  if (!name || !word) return;
  state.profile.name = name;
  state.profile.word2027 = word;
  saveState();
  checkOnboarding();
  render();
  showToast(`Welcome, ${name}!`);
});

function updateSidebarMeta() {
  const yr = getCurrentYear();
  document.title = `${yr} Life Planner`;
  const sidebarYear = document.getElementById('sidebar-year');
  const mobileYear = document.getElementById('mobile-year-label');
  if (sidebarYear) sidebarYear.textContent = yr;
  if (mobileYear) mobileYear.textContent = yr;

  const word = state.profile.word2027 || '';
  const sidebarWord = document.getElementById('sidebar-word');
  const mobileWord = document.getElementById('mobile-word-label');
  const mobileDate = document.getElementById('mobile-date-label');
  if (sidebarWord) sidebarWord.textContent = word;
  if (mobileWord) mobileWord.textContent = word;
  if (mobileDate) {
    mobileDate.textContent = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  const water = getTodayWater();
  const badge = document.getElementById('sidebar-water-badge');
  const bar = document.getElementById('sidebar-water-bar');
  if (badge) badge.textContent = `${water} / ${WATER_GOAL}`;
  if (bar) bar.style.width = `${Math.round((water / WATER_GOAL) * 100)}%`;
}

function renderNav() {
  const nav = document.getElementById('nav-list');
  if (!nav) return;
  nav.innerHTML = NAV_ITEMS.map(item => {
    const active = item.id === currentView;
    return `
      <button type="button" data-nav="${item.id}"
        class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition ${
          active
            ? 'bg-white/90 text-ink shadow-sm border border-white'
            : 'text-slate-600 hover:bg-white/50 hover:text-ink'
        }">
        <svg class="w-4 h-4 shrink-0 ${active ? 'text-indigo-600' : 'text-slate-400'}" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="${item.icon}"/>
        </svg>
        <span class="truncate">${item.label}</span>
        ${active ? '<span class="ml-auto w-1.5 h-1.5 rounded-full bg-indigo-500"></span>' : ''}
      </button>
    `;
  }).join('');

  nav.querySelectorAll('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentView = btn.getAttribute('data-nav');
      closeMobileDrawer();
      render();
    });
  });
}

/* ============================================================
   VIEW 1: TODAY
============================================================ */
function renderToday(container) {
  const todayKey = getTodayKey();
  const name = state.profile.name || 'Friend';
  const word = state.profile.word2027 || '';
  const todayMood = state.moods[todayKey] || null;
  const journalText = state.journals[todayKey] || '';
  const water = getTodayWater();

  const doneHabits = state.habits.filter(h => h.completedDates && h.completedDates[todayKey]).length;
  const totalHabits = state.habits.length;
  const habitPct = totalHabits === 0 ? 0 : Math.round((doneHabits / totalHabits) * 100);

  container.innerHTML = `
    <div class="space-y-5">
      <section class="relative glass rounded-3xl overflow-hidden p-6 sm:p-8 min-h-[210px] flex flex-col justify-between">
        <svg viewBox="0 0 1000 220" preserveAspectRatio="none"
          class="absolute inset-0 w-full h-full pointer-events-none opacity-65" aria-hidden="true">
          <defs>
            <linearGradient id="skyGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#dbeafe" stop-opacity="0.7"/>
              <stop offset="55%" stop-color="#ede9fe" stop-opacity="0.5"/>
              <stop offset="100%" stop-color="#e0e7ff" stop-opacity="0.75"/>
            </linearGradient>
            <linearGradient id="mtn1" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#c7d2fe" stop-opacity="0.7"/>
              <stop offset="100%" stop-color="#e0e7ff" stop-opacity="0.3"/>
            </linearGradient>
            <linearGradient id="mtn2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#a5b4fc" stop-opacity="0.55"/>
              <stop offset="100%" stop-color="#ddd6fe" stop-opacity="0.25"/>
            </linearGradient>
          </defs>
          <rect width="1000" height="220" fill="url(#skyGrad)"/>
          <circle cx="780" cy="62" r="28" fill="#ffffff" opacity="0.6"/>
          <path d="M0 190 L180 110 L340 165 L520 78 L710 155 L860 102 L1000 170 L1000 220 L0 220 Z" fill="url(#mtn1)"/>
          <path d="M0 220 L120 148 L290 190 L460 124 L640 182 L820 132 L1000 195 L1000 220 Z" fill="url(#mtn2)"/>
        </svg>

        <div class="relative z-10 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div class="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              ${formatDisplayDate()}
            </div>
            <h1 class="font-serif text-3xl sm:text-5xl font-semibold text-ink mt-1.5 leading-tight">
              ${getGreetingPrefix()}, ${escapeHTML(name)}
            </h1>
            ${word ? `<p class="text-sm text-slate-600 mt-2">My word for ${getCurrentYear()} is <em class="font-serif font-semibold text-indigo-700">${escapeHTML(word)}</em></p>` : ''}
          </div>
          <div class="px-4 py-2 rounded-full bg-white/80 border border-white text-xs font-semibold text-ink shadow-sm">
            ${doneHabits} of ${totalHabits} habits done
          </div>
        </div>

        <div class="relative z-10 mt-6">
          <div class="w-full h-2 rounded-full bg-white/75 overflow-hidden">
            <div class="h-full rounded-full bg-gradient-to-r from-sky-400 via-indigo-500 to-purple-500 transition-all duration-500" style="width: ${habitPct}%"></div>
          </div>
        </div>
      </section>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div class="lg:col-span-2 space-y-5">
          <section class="glass rounded-3xl p-5 sm:p-6">
            <div class="flex items-center justify-between mb-4">
              <h2 class="font-serif text-xl font-semibold text-ink">Today's habits</h2>
              <span class="text-xs font-medium text-slate-500">${doneHabits} / ${totalHabits}</span>
            </div>
            <form id="habit-form" class="flex gap-2 mb-4">
              <input id="habit-input" type="text" placeholder="Add a daily habit..." maxlength="60"
                class="flex-1 min-w-0 px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
              <button type="submit" class="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-sm font-semibold shadow-sm shrink-0">Add</button>
            </form>
            ${state.habits.length === 0 ? `
              <div class="rounded-2xl border border-dashed border-slate-300/80 bg-white/35 p-5 text-center text-sm text-slate-500">
                No habits yet. Add your first daily habit above.
              </div>
            ` : `
              <div class="space-y-2">
                ${state.habits.map(h => {
                  const checked = !!(h.completedDates && h.completedDates[todayKey]);
                  return `
                    <div class="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/75 border border-white/95">
                      <label class="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                        <input type="checkbox" data-habit-toggle="${h.id}" ${checked ? 'checked' : ''}
                          class="w-4 h-4 rounded accent-indigo-600 cursor-pointer" />
                        <span class="text-sm truncate ${checked ? 'line-through text-slate-400' : 'text-ink font-medium'}">${escapeHTML(h.title)}</span>
                      </label>
                      <div class="flex gap-2.5 text-xs font-semibold shrink-0">
                        <button type="button" data-habit-edit="${h.id}" class="text-indigo-600 hover:underline">Edit</button>
                        <button type="button" data-habit-delete="${h.id}" class="text-rose-500 hover:underline">Delete</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
          </section>

          <section class="glass rounded-3xl p-5 sm:p-6">
            <h2 class="font-serif text-xl font-semibold text-ink mb-4">To-do list</h2>
            <form id="todo-form" class="flex gap-2 mb-4">
              <input id="todo-input" type="text" placeholder="Add a task for today..." maxlength="120"
                class="flex-1 min-w-0 px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
              <button type="submit" class="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-500 to-purple-500 text-white text-sm font-semibold shadow-sm shrink-0">Add</button>
            </form>
            ${state.todos.length === 0 ? `
              <div class="rounded-2xl border border-dashed border-slate-300/80 bg-white/35 p-5 text-center text-sm text-slate-500">
                Nothing on your list yet.
              </div>
            ` : `
              <div class="space-y-2">
                ${state.todos.map(t => `
                  <div class="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/75 border border-white/95">
                    <label class="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                      <input type="checkbox" data-todo-toggle="${t.id}" ${t.done ? 'checked' : ''}
                        class="w-4 h-4 rounded accent-indigo-600 cursor-pointer" />
                      <span class="text-sm break-words ${t.done ? 'line-through text-slate-400' : 'text-ink'}">${escapeHTML(t.text)}</span>
                    </label>
                    <div class="flex gap-2.5 text-xs font-semibold shrink-0">
                      <button type="button" data-todo-edit="${t.id}" class="text-indigo-600 hover:underline">Edit</button>
                      <button type="button" data-todo-delete="${t.id}" class="text-rose-500 hover:underline">Delete</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            `}
          </section>
        </div>

        <div class="space-y-5">
          <section class="health-card rounded-3xl p-5 text-center">
            <div class="flex items-center justify-between mb-2">
              <h2 class="font-serif text-lg font-semibold text-ink">Water</h2>
              <span class="text-[11px] font-medium text-slate-500">tap the glass</span>
            </div>
            <button id="today-water-glass" type="button" aria-label="Tap to fill water glass"
              class="water-glass-btn mx-auto my-1 p-1 rounded-2xl hover:bg-white/35 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-300">
              ${buildWaterGlassSVG(water)}
            </button>
            <div class="num-readout text-3xl font-semibold text-ink">${water} <span class="text-sm font-sans font-medium text-slate-500">/ ${WATER_GOAL}</span></div>
            <div class="flex items-center justify-center gap-2 mt-3">
              <button id="today-water-undo" type="button" ${water === 0 ? 'disabled' : ''}
                class="px-3.5 py-1.5 rounded-full bg-white/85 border border-white text-xs font-semibold text-ink shadow-sm disabled:opacity-40">− Undo</button>
              <button id="today-water-reset" type="button" ${water === 0 ? 'disabled' : ''}
                class="px-3.5 py-1.5 rounded-full bg-white/70 border border-white text-xs font-semibold text-slate-600 shadow-sm disabled:opacity-40">Reset</button>
            </div>
          </section>

          <section class="glass rounded-3xl p-5">
            <h2 class="font-serif text-lg font-semibold text-ink mb-3">How are you feeling?</h2>
            <div class="grid grid-cols-5 gap-1.5">
              ${MOODS.map(m => {
                const active = todayMood === m.id;
                return `
                  <button type="button" data-mood="${m.id}"
                    class="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl border transition ${
                      active
                        ? 'bg-white border-indigo-300 shadow-sm scale-[1.03]'
                        : 'bg-white/55 border-white/80 hover:bg-white/85'
                    }">
                    <span class="text-xl">${m.emoji}</span>
                    <span class="text-[10px] font-semibold text-slate-600 mt-1">${m.label}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </section>

          <section class="glass rounded-3xl p-5">
            <h2 class="font-serif text-lg font-semibold text-ink mb-2">Daily note</h2>
            <textarea id="today-journal" rows="4" placeholder="A few quiet lines about today..."
              class="w-full px-3.5 py-2.5 rounded-2xl bg-white/80 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none">${escapeHTML(journalText)}</textarea>
            <div class="flex justify-end mt-2">
              <button id="save-journal-btn" type="button"
                class="px-4 py-1.5 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-xs font-semibold shadow-sm">
                Save note
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  document.getElementById('habit-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('habit-input');
    const title = input.value.trim();
    if (!title) return;
    state.habits.push({ id: uid(), title, completedDates: {} });
    saveState();
    render();
  });

  container.querySelectorAll('[data-habit-toggle]').forEach(cb => {
    cb.addEventListener('change', () => {
      const h = state.habits.find(x => x.id === cb.getAttribute('data-habit-toggle'));
      if (!h) return;
      if (!h.completedDates) h.completedDates = {};
      h.completedDates[todayKey] = cb.checked;
      saveState();
      render();
    });
  });

  container.querySelectorAll('[data-habit-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const h = state.habits.find(x => x.id === btn.getAttribute('data-habit-edit'));
      if (!h) return;
      openEditPrompt('Edit habit', h.title, (newTitle) => {
        h.title = newTitle;
        saveState();
        render();
      });
    });
  });

  container.querySelectorAll('[data-habit-delete]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-habit-delete');
      state.habits = state.habits.filter(x => x.id !== id);
      saveState();
      render();
    });
  });

  document.getElementById('todo-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('todo-input');
    const text = input.value.trim();
    if (!text) return;
    state.todos.unshift({ id: uid(), text, done: false, createdAt: todayKey });
    saveState();
    render();
  });

  container.querySelectorAll('[data-todo-toggle]').forEach(cb => {
    cb.addEventListener('change', () => {
      const t = state.todos.find(x => x.id === cb.getAttribute('data-todo-toggle'));
      if (!t) return;
      t.done = cb.checked;
      saveState();
      render();
    });
  });

  container.querySelectorAll('[data-todo-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = state.todos.find(x => x.id === btn.getAttribute('data-todo-edit'));
      if (!t) return;
      openEditPrompt('Edit task', t.text, (newText) => {
        t.text = newText;
        saveState();
        render();
      });
    });
  });

  container.querySelectorAll('[data-todo-delete]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-todo-delete');
      state.todos = state.todos.filter(x => x.id !== id);
      saveState();
      render();
    });
  });

  document.getElementById('today-water-glass')?.addEventListener('click', () => setWaterCount(1));
  document.getElementById('today-water-undo')?.addEventListener('click', () => setWaterCount(-1));
  document.getElementById('today-water-reset')?.addEventListener('click', () => resetWater());

  container.querySelectorAll('[data-mood]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.moods[todayKey] = btn.getAttribute('data-mood');
      saveState();
      render();
      showToast('Mood saved');
    });
  });

  document.getElementById('save-journal-btn').addEventListener('click', () => {
    state.journals[todayKey] = document.getElementById('today-journal').value;
    saveState();
    showToast('Daily note saved');
  });
}

/* ============================================================
   VIEW 2: CALENDAR
============================================================ */
function renderCalendar(container) {
  const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const todayKey = getTodayKey();
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  let cellsHTML = '';
  for (let i = 0; i < firstDay; i++) {
    cellsHTML += `<div class="min-h-[82px] sm:min-h-[96px] rounded-2xl bg-white/20 border border-white/40"></div>`;
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const plans = state.events[key] || [];
    const isToday = key === todayKey;

    cellsHTML += `
      <div data-cal-day="${key}"
        class="min-h-[82px] sm:min-h-[96px] rounded-2xl p-2 border transition cursor-pointer flex flex-col gap-1 ${
          isToday
            ? 'bg-white/95 border-indigo-300 shadow-sm'
            : 'bg-white/60 border-white/85 hover:bg-white/85'
        }">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold ${isToday ? 'text-indigo-600' : 'text-slate-600'}">${d}</span>
        </div>
        <div class="space-y-1 overflow-y-auto max-h-[60px]">
          ${plans.map(p => `
            <button type="button" data-cal-event="${p.id}" data-cal-date="${key}"
              class="w-full text-left px-1.5 py-0.5 rounded-lg bg-gradient-to-r from-blue-100 to-purple-100 text-[10px] font-medium text-indigo-800 truncate hover:from-blue-200 hover:to-purple-200">
              ${escapeHTML(p.title)}
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <section class="glass rounded-3xl p-5 sm:p-6 space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="font-serif text-3xl sm:text-4xl font-semibold text-ink">${MONTH_NAMES[calendarMonth]} ${calendarYear}</h1>
          <p class="text-sm text-slate-500 mt-0.5">Tap a day to add a plan, or tap a plan to edit or delete it.</p>
        </div>
        <div class="flex items-center gap-2">
          <button id="cal-prev" type="button" class="px-3.5 py-2 rounded-xl bg-white/85 border border-white text-xs font-semibold text-ink shadow-sm">← Prev</button>
          <button id="cal-today" type="button" class="px-3.5 py-2 rounded-xl bg-white/75 border border-white text-xs font-semibold text-indigo-600 shadow-sm">Today</button>
          <button id="cal-next" type="button" class="px-3.5 py-2 rounded-xl bg-white/85 border border-white text-xs font-semibold text-ink shadow-sm">Next →</button>
        </div>
      </div>
      <div class="grid grid-cols-7 gap-2 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        ${weekdays.map(w => `<div>${w}</div>`).join('')}
      </div>
      <div class="grid grid-cols-7 gap-2">
        ${cellsHTML}
      </div>
    </section>
  `;

  document.getElementById('cal-prev').addEventListener('click', () => {
    calendarMonth--;
    if (calendarMonth < 0) { calendarMonth = 11; calendarYear--; }
    render();
  });

  document.getElementById('cal-next').addEventListener('click', () => {
    calendarMonth++;
    if (calendarMonth > 11) { calendarMonth = 0; calendarYear++; }
    render();
  });

  document.getElementById('cal-today').addEventListener('click', () => {
    const now = new Date();
    calendarYear = now.getFullYear();
    calendarMonth = now.getMonth();
    render();
  });

  container.querySelectorAll('[data-cal-day]').forEach(cell => {
    cell.addEventListener('click', (e) => {
      if (e.target.closest('[data-cal-event]')) return;
      const dateKey = cell.getAttribute('data-cal-day');
      openModal(`
        <h3 class="font-serif text-xl font-semibold text-ink mb-1">Add plan</h3>
        <p class="text-xs text-slate-500 mb-4">${dateKey}</p>
        <form id="cal-add-form" class="space-y-4">
          <input id="cal-add-input" type="text" required maxlength="80" placeholder="Plan title..."
            class="w-full px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          <div class="flex justify-end gap-2">
            <button id="cal-add-cancel" type="button" class="px-4 py-2 rounded-xl bg-white/80 text-xs font-semibold text-slate-600">Cancel</button>
            <button type="submit" class="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-xs font-semibold">Add</button>
          </div>
        </form>
      `, (body, close) => {
        const input = body.querySelector('#cal-add-input');
        input.focus();
        body.querySelector('#cal-add-cancel').addEventListener('click', close);
        body.querySelector('#cal-add-form').addEventListener('submit', (ev) => {
          ev.preventDefault();
          const title = input.value.trim();
          if (!title) return;
          if (!state.events[dateKey]) state.events[dateKey] = [];
          state.events[dateKey].push({ id: uid(), title });
          saveState();
          close();
          render();
        });
      });
    });
  });

  container.querySelectorAll('[data-cal-event]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const dateKey = btn.getAttribute('data-cal-date');
      const eventId = btn.getAttribute('data-cal-event');
      const list = state.events[dateKey] || [];
      const plan = list.find(x => x.id === eventId);
      if (!plan) return;

      openModal(`
        <h3 class="font-serif text-xl font-semibold text-ink mb-1">Edit plan</h3>
        <p class="text-xs text-slate-500 mb-4">${dateKey}</p>
        <form id="cal-edit-form" class="space-y-4">
          <input id="cal-edit-input" type="text" required maxlength="80" value="${escapeHTML(plan.title)}"
            class="w-full px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          <div class="flex items-center justify-between gap-2">
            <button id="cal-edit-delete" type="button" class="px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-600">Delete</button>
            <div class="flex gap-2">
              <button id="cal-edit-cancel" type="button" class="px-4 py-2 rounded-xl bg-white/80 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-xs font-semibold">Save</button>
            </div>
          </div>
        </form>
      `, (body, close) => {
        const input = body.querySelector('#cal-edit-input');
        input.focus();
        input.select();
        body.querySelector('#cal-edit-cancel').addEventListener('click', close);
        body.querySelector('#cal-edit-delete').addEventListener('click', () => {
          state.events[dateKey] = list.filter(x => x.id !== eventId);
          if (state.events[dateKey].length === 0) delete state.events[dateKey];
          saveState();
          close();
          render();
        });
        body.querySelector('#cal-edit-form').addEventListener('submit', (ev) => {
          ev.preventDefault();
          const title = input.value.trim();
          if (!title) return;
          plan.title = title;
          saveState();
          close();
          render();
        });
      });
    });
  });
}

/* ============================================================
   VIEW 3: HEALTH
============================================================ */
function renderHealth(container) {
  const water = getTodayWater();
  const sleep = getTodaySleep();
  const displaySleep = sleep > 0 ? sleep : 0;
  const arcSleep = sleep > 0 ? sleep : SLEEP_MIN;
  const steps = getTodaySteps();
  const stepsPct = Math.max(0, Math.min(1, steps / STEPS_GOAL));

  const arcFrac = Math.max(0, Math.min(1, (arcSleep - SLEEP_MIN) / (SLEEP_MAX - SLEEP_MIN)));
  const arcAngle = Math.PI - arcFrac * Math.PI;
  const cx = 130, cy = 118, r = 86;
  const knobX = cx + r * Math.cos(arcAngle);
  const knobY = cy - r * Math.sin(arcAngle);
  const arcLen = Math.PI * r;
  const arcDash = sleep > 0 ? arcFrac * arcLen : 0;

  const sR = 54;
  const sCirc = 2 * Math.PI * sR;
  const sOffset = sCirc * (1 - stepsPct);
  const sAngle = -Math.PI / 2 + stepsPct * 2 * Math.PI;
  const sKnobX = 68 + sR * Math.cos(sAngle);
  const sKnobY = 68 + sR * Math.sin(sAngle);
  const shoeLeft = Math.round(stepsPct * 78);

  const weekDays = [];
  for (let i = 6; i >= 0; i--) {
    const key = getDateKeyDaysAgo(i);
    const d = new Date();
    d.setDate(d.getDate() - i);
    const letter = d.toLocaleDateString('en-US', { weekday: 'narrow' });
    weekDays.push({
      letter,
      sleep: Number(state.health.sleepLogs[key] || 0),
      water: Number(state.health.waterLogs[key] || 0),
    });
  }

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h1 class="font-serif text-3xl sm:text-4xl font-semibold text-ink">Health</h1>
          <p class="text-sm text-slate-500 mt-1">Daily hydration, sleep, movement, and your 7-day rhythm.</p>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section class="health-card rounded-3xl p-6 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <h2 class="font-serif text-2xl font-semibold text-ink">Water</h2>
            <span class="text-xs font-medium text-slate-500">tap the glass</span>
          </div>
          <div class="flex items-center justify-center gap-6 sm:gap-10 my-5">
            <button id="health-water-glass" type="button" aria-label="Tap to add a glass of water"
              class="water-glass-btn p-1 rounded-2xl hover:bg-white/35 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-300">
              ${buildWaterGlassSVG(water)}
            </button>
            <div class="text-left">
              <div class="num-readout text-5xl font-semibold text-ink leading-none">${water}</div>
              <div class="text-sm text-slate-500 mt-1.5">of ${WATER_GOAL} glasses</div>
              <div class="flex items-center gap-2 mt-4">
                <button id="health-water-undo" type="button" ${water === 0 ? 'disabled' : ''}
                  class="px-5 py-2 rounded-full bg-white/85 border border-white text-xs font-semibold text-ink shadow-sm hover:bg-white disabled:opacity-40 transition">
                  Undo
                </button>
              </div>
            </div>
          </div>
          <div class="flex items-center gap-2 pt-2">
            ${Array.from({ length: WATER_GOAL }).map((_, i) => `
              <span class="w-3 h-3 rounded-full border border-white/90 transition ${
                i < water ? 'bg-gradient-to-br from-sky-500 to-indigo-600 shadow-sm' : 'bg-white/60'
              }"></span>
            `).join('')}
          </div>
        </section>

        <section class="health-card rounded-3xl p-6 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <h2 class="font-serif text-2xl font-semibold text-ink">Sleep</h2>
            <span class="text-xs font-medium text-slate-500">drag the dial</span>
          </div>
          <div class="flex flex-col items-center my-2">
            <svg id="sleep-dial-svg" viewBox="0 0 260 148" class="w-full max-w-[280px] select-none touch-none cursor-pointer">
              <defs>
                <linearGradient id="sleepArcGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stop-color="#3b82f6"/>
                  <stop offset="100%" stop-color="#7c3aed"/>
                </linearGradient>
              </defs>
              <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="20" stroke-linecap="round"/>
              <path id="sleep-active-arc" d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="url(#sleepArcGrad)" stroke-width="20" stroke-linecap="round"
                stroke-dasharray="${arcDash} ${arcLen}"/>
              <circle cx="${cx}" cy="${cy - 18}" r="18" fill="rgba(255,255,255,0.92)"/>
              <text x="${cx}" y="58" text-anchor="middle" class="fill-slate-500 text-[11px] font-semibold">8h</text>
              <text x="${cx - r}" y="139" text-anchor="middle" class="fill-slate-500 text-[11px] font-semibold">4h</text>
              <text x="${cx + r}" y="139" text-anchor="middle" class="fill-slate-500 text-[11px] font-semibold">12h</text>
              <circle id="sleep-knob" cx="${knobX}" cy="${knobY}" r="13" fill="#ffffff" stroke="rgba(79,70,229,0.28)" stroke-width="3"/>
            </svg>
          </div>
          <div class="flex items-baseline gap-2.5 pt-1">
            <span id="sleep-value-text" class="num-readout text-4xl font-semibold text-ink">${displaySleep > 0 ? displaySleep : '0'}</span>
            <span class="text-sm text-slate-500">hours · goal ${SLEEP_GOAL}</span>
          </div>
        </section>

        <section class="health-card rounded-3xl p-6 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <h2 class="font-serif text-2xl font-semibold text-ink">Steps</h2>
            <span class="text-xs font-medium text-slate-500">tap the shoes</span>
          </div>
          <div class="flex items-center justify-center gap-6 sm:gap-10 my-4">
            <div class="relative w-[136px] h-[136px] shrink-0">
              <svg viewBox="0 0 136 136" class="w-full h-full">
                <defs>
                  <linearGradient id="stepsRingGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#3b82f6"/>
                    <stop offset="100%" stop-color="#7c3aed"/>
                  </linearGradient>
                </defs>
                <circle cx="68" cy="68" r="${sR}" fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="11"/>
                <circle cx="68" cy="68" r="${sR}" fill="none" stroke="url(#stepsRingGrad)" stroke-width="11" stroke-linecap="round"
                  stroke-dasharray="${sCirc}" stroke-dashoffset="${sOffset}" transform="rotate(-90 68 68)"/>
                <circle cx="${sKnobX}" cy="${sKnobY}" r="7" fill="#ffffff" stroke="rgba(79,70,229,0.35)" stroke-width="2.5"/>
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center">
                <div class="num-readout text-2xl font-semibold text-ink">${steps.toLocaleString()}</div>
                <div class="text-[11px] text-slate-500">of ${STEPS_GOAL.toLocaleString()}</div>
              </div>
            </div>
            <div class="flex flex-col gap-2.5">
              <button id="steps-add-1k" type="button"
                class="px-5 py-2.5 rounded-full bg-white/90 border border-white text-xs font-semibold text-ink shadow-sm hover:bg-white transition">
                + 1,000
              </button>
              <button id="steps-reset" type="button" ${steps === 0 ? 'disabled' : ''}
                class="px-5 py-2.5 rounded-full bg-white/75 border border-white text-xs font-semibold text-slate-600 shadow-sm hover:bg-white disabled:opacity-40 transition">
                Reset
              </button>
            </div>
          </div>
          <div class="relative pt-7 pb-1">
            <button id="steps-shoes-btn" type="button" aria-label="Tap sneakers to add 500 steps"
              style="left: ${shoeLeft}%;"
              class="absolute top-0 text-2xl transition-all duration-300 cursor-pointer hover:scale-110 active:scale-95 focus:outline-none">
              👟
            </button>
            <div class="flex items-center justify-between text-xs pr-1">
              ${Array.from({ length: 8 }).map((_, i) => `
                <span class="w-2.5 h-1.5 rounded-full ${((i + 1) / 8) <= stepsPct ? 'bg-indigo-600' : 'bg-slate-400/35'}"></span>
              `).join('')}
              <span class="text-sm">🏁</span>
            </div>
          </div>
        </section>

        <section class="health-card rounded-3xl p-6 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <h2 class="font-serif text-2xl font-semibold text-ink">This week</h2>
            <span class="text-xs font-medium text-slate-500">sleep and water</span>
          </div>
          <div class="grid grid-cols-7 gap-2.5 items-end h-44 my-4 px-1">
            ${weekDays.map(day => {
              const sH = Math.round((Math.min(day.sleep, SLEEP_MAX) / SLEEP_MAX) * 100);
              const wH = Math.round((Math.min(day.water, WATER_GOAL) / WATER_GOAL) * 100);
              return `
                <div class="flex flex-col items-center h-full justify-end gap-2">
                  <div class="flex items-end gap-1 h-32 w-full justify-center">
                    <div title="Sleep: ${day.sleep}h" class="w-2.5 sm:w-3 h-full rounded-full bg-white/55 border border-white/80 overflow-hidden flex items-end">
                      <div class="w-full rounded-full bg-gradient-to-t from-purple-500 to-violet-300 transition-all duration-300" style="height: ${sH}%"></div>
                    </div>
                    <div title="Water: ${day.water}/${WATER_GOAL}" class="w-2.5 sm:w-3 h-full rounded-full bg-white/55 border border-white/80 overflow-hidden flex items-end">
                      <div class="w-full rounded-full bg-gradient-to-t from-sky-500 to-blue-300 transition-all duration-300" style="height: ${wH}%"></div>
                    </div>
                  </div>
                  <span class="text-[11px] font-semibold text-slate-500">${day.letter}</span>
                </div>
              `;
            }).join('')}
          </div>
          <div class="flex items-center gap-5 text-xs font-medium text-slate-600 pt-1">
            <div class="flex items-center gap-2">
              <span class="w-3 h-3 rounded bg-gradient-to-br from-violet-400 to-purple-500"></span>
              Sleep
            </div>
            <div class="flex items-center gap-2">
              <span class="w-3 h-3 rounded bg-gradient-to-br from-blue-400 to-sky-500"></span>
              Water
            </div>
          </div>
        </section>
      </div>
    </div>
  `;

  document.getElementById('health-water-glass')?.addEventListener('click', () => setWaterCount(1));
  document.getElementById('health-water-undo')?.addEventListener('click', () => setWaterCount(-1));
  document.getElementById('steps-add-1k')?.addEventListener('click', () => addSteps(1000));
  document.getElementById('steps-reset')?.addEventListener('click', () => resetSteps());
  document.getElementById('steps-shoes-btn')?.addEventListener('click', () => addSteps(500));

  const dialSvg = document.getElementById('sleep-dial-svg');
  const activeArc = document.getElementById('sleep-active-arc');
  const knob = document.getElementById('sleep-knob');
  const valueText = document.getElementById('sleep-value-text');

  let dragging = false;
  function updateSleepFromEvent(e) {
    const rect = dialSvg.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const x = ((clientX - rect.left) / rect.width) * 260;
    const y = ((clientY - rect.top) / rect.height) * 148;
    let angle = Math.atan2(cy - y, x - cx);
    if (angle < 0) angle = x < cx ? Math.PI : 0;
    angle = Math.max(0, Math.min(Math.PI, angle));
    const frac = (Math.PI - angle) / Math.PI;
    const hours = Math.round((SLEEP_MIN + frac * (SLEEP_MAX - SLEEP_MIN)) * 2) / 2;
    setTodaySleep(hours);

    const snappedFrac = (hours - SLEEP_MIN) / (SLEEP_MAX - SLEEP_MIN);
    const snappedAngle = Math.PI - snappedFrac * Math.PI;
    knob.setAttribute('cx', cx + r * Math.cos(snappedAngle));
    knob.setAttribute('cy', cy - r * Math.sin(snappedAngle));
    activeArc.setAttribute('stroke-dasharray', `${snappedFrac * arcLen} ${arcLen}`);
    valueText.textContent = hours;
  }

  if (dialSvg) {
    dialSvg.addEventListener('mousedown', (e) => { dragging = true; updateSleepFromEvent(e); });
    window.addEventListener('mousemove', (e) => { if (dragging) updateSleepFromEvent(e); });
    window.addEventListener('mouseup', () => { if (dragging) { dragging = false; render(); } });
    dialSvg.addEventListener('touchstart', (e) => { dragging = true; updateSleepFromEvent(e); }, { passive: true });
    window.addEventListener('touchmove', (e) => { if (dragging) updateSleepFromEvent(e); }, { passive: true });
    window.addEventListener('touchend', () => { if (dragging) { dragging = false; render(); } });
  }
}

/* ============================================================
   VIEW 4: GOALS
============================================================ */
function renderGoals(container) {
  const totalPct = state.goals.length === 0
    ? 0
    : Math.round(state.goals.reduce((sum, g) => sum + (g.progress || 0), 0) / state.goals.length);

  container.innerHTML = `
    <div class="space-y-5">
      <section class="glass rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="font-serif text-3xl sm:text-4xl font-semibold text-ink">Goals</h1>
          <p class="text-sm text-slate-500 mt-1">Track your biggest ${getCurrentYear()} goals step by step.</p>
        </div>
        <div class="text-right">
          <div class="num-readout text-5xl font-semibold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">${totalPct}%</div>
          <div class="text-xs font-medium text-slate-500 mt-0.5">total progress</div>
        </div>
      </section>

      <section class="glass rounded-3xl p-5 sm:p-6">
        <form id="goal-form" class="flex gap-2 mb-5">
          <input id="goal-input" type="text" placeholder="Add a ${getCurrentYear()} goal..." maxlength="90"
            class="flex-1 min-w-0 px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          <button type="submit" class="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-500 text-white text-sm font-semibold shrink-0">Add goal</button>
        </form>
        ${state.goals.length === 0 ? `
          <div class="rounded-2xl border border-dashed border-slate-300/80 bg-white/35 p-8 text-center text-sm text-slate-500">
            No goals added yet. Add your first ${getCurrentYear()} goal above.
          </div>
        ` : `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${state.goals.map(g => `
              <div class="rounded-2xl bg-white/75 border border-white/95 p-5 space-y-3">
                <div class="flex items-start justify-between gap-2">
                  <h3 class="font-serif text-lg font-semibold text-ink leading-snug">${escapeHTML(g.title)}</h3>
                  <div class="flex gap-2 text-xs font-semibold shrink-0">
                    <button type="button" data-goal-edit="${g.id}" class="text-indigo-600 hover:underline">Edit</button>
                    <button type="button" data-goal-delete="${g.id}" class="text-rose-500 hover:underline">Delete</button>
                  </div>
                </div>
                <div class="w-full h-2.5 rounded-full bg-slate-200/70 overflow-hidden">
                  <div class="h-full rounded-full bg-gradient-to-r from-sky-400 via-indigo-500 to-purple-500 transition-all duration-300" style="width: ${g.progress}%"></div>
                </div>
                <div class="flex items-center justify-between">
                  <span class="num-readout text-sm font-semibold text-ink">${g.progress}%</span>
                  <div class="flex gap-2">
                    <button type="button" data-goal-minus="${g.id}" class="w-9 h-9 rounded-full bg-white border border-slate-200 text-ink font-semibold hover:bg-slate-50">−</button>
                    <button type="button" data-goal-plus="${g.id}" class="w-9 h-9 rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 text-white font-semibold">+</button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </section>
    </div>
  `;

  document.getElementById('goal-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('goal-input');
    const title = input.value.trim();
    if (!title) return;
    state.goals.push({ id: uid(), title, progress: 0 });
    saveState();
    render();
  });

  container.querySelectorAll('[data-goal-plus]').forEach(btn => {
    btn.addEventListener('click', () => {
      const g = state.goals.find(x => x.id === btn.getAttribute('data-goal-plus'));
      if (!g) return;
      g.progress = Math.min(100, (g.progress || 0) + 10);
      saveState();
      render();
    });
  });

  container.querySelectorAll('[data-goal-minus]').forEach(btn => {
    btn.addEventListener('click', () => {
      const g = state.goals.find(x => x.id === btn.getAttribute('data-goal-minus'));
      if (!g) return;
      g.progress = Math.max(0, (g.progress || 0) - 10);
      saveState();
      render();
    });
  });

  container.querySelectorAll('[data-goal-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const g = state.goals.find(x => x.id === btn.getAttribute('data-goal-edit'));
      if (!g) return;
      openEditPrompt('Edit goal', g.title, (newTitle) => {
        g.title = newTitle;
        saveState();
        render();
      });
    });
  });

  container.querySelectorAll('[data-goal-delete]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-goal-delete');
      state.goals = state.goals.filter(x => x.id !== id);
      saveState();
      render();
    });
  });
}

/* ============================================================
   VIEW 5: VISION BOARD
============================================================ */
function renderVision(container) {
  container.innerHTML = `
    <div class="space-y-5">
      <section class="glass rounded-3xl p-5 sm:p-6">
        <div class="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <h1 class="font-serif text-3xl sm:text-4xl font-semibold text-ink">Vision board</h1>
            <p class="text-sm text-slate-500 mt-1">Upload photos from your phone or laptop and drag them anywhere.</p>
          </div>
          ${state.vision.length > 0 ? `
            <button id="vision-auto-arrange" type="button"
              class="px-4 py-2 rounded-xl bg-white/80 border border-white text-xs font-semibold text-indigo-600 shadow-sm hover:bg-white transition">
              Auto-arrange grid
            </button>
          ` : ''}
        </div>

        <form id="vision-form" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 mb-5">
          <input id="vision-text" type="text" placeholder="Affirmation or caption (optional if uploading a photo)..."
            class="sm:col-span-2 px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          <input id="vision-img" type="url" placeholder="Optional image URL..."
            class="px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          <label class="flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-white/90 border border-indigo-200/80 text-xs font-semibold text-indigo-700 cursor-pointer hover:bg-white transition shadow-sm">
            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/>
            </svg>
            <span id="vision-file-label" class="truncate">Upload photo</span>
            <input id="vision-file" type="file" accept="image/*" class="hidden" />
          </label>
          <button type="submit" class="sm:col-span-2 lg:col-span-4 lg:justify-self-end px-6 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-500 text-white text-sm font-semibold shadow-sm hover:opacity-95 transition">
            Add to board
          </button>
        </form>

        ${state.vision.length === 0 ? `
          <div class="rounded-2xl border border-dashed border-slate-300/80 bg-white/35 p-10 text-center text-sm text-slate-500">
            Your vision board is empty. Upload a photo or add your first note above.
          </div>
        ` : `
          <div id="vision-canvas" class="relative w-full min-h-[540px] rounded-3xl bg-white/35 border border-dashed border-indigo-200/80 overflow-hidden p-3 touch-none">
            ${state.vision.map((v, idx) => {
              const defaultX = 16 + (idx % 3) * 235;
              const defaultY = 16 + Math.floor(idx / 3) * 245;
              const posX = typeof v.x === 'number' ? v.x : defaultX;
              const posY = typeof v.y === 'number' ? v.y : defaultY;
              const z = typeof v.z === 'number' ? v.z : idx + 1;
              return `
                <div data-vision-card="${v.id}"
                  style="left: ${posX}px; top: ${posY}px; z-index: ${z};"
                  class="vision-drag-card absolute w-[215px] rounded-2xl bg-white/88 border border-white overflow-hidden shadow-md flex flex-col select-none cursor-grab active:cursor-grabbing active:shadow-xl transition-shadow">
                  ${v.imageUrl ? `<img src="${escapeHTML(v.imageUrl)}" alt="${escapeHTML(v.text || 'Vision photo')}" draggable="false" onerror="this.style.display='none'" class="w-full h-36 object-cover pointer-events-none" />` : ''}
                  <div class="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                    ${v.text ? `<p class="font-serif text-sm text-ink leading-snug">${escapeHTML(v.text)}</p>` : ''}
                    <div class="flex items-center justify-between text-[11px] font-semibold">
                      <span class="text-slate-400">⋮⋮ Drag</span>
                      <div class="flex gap-2.5">
                        <button type="button" data-vision-edit="${v.id}" class="text-indigo-600 hover:underline">Edit</button>
                        <button type="button" data-vision-delete="${v.id}" class="text-rose-500 hover:underline">Delete</button>
                      </div>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </section>
    </div>
  `;

  function compressImageFile(file, maxSize = 680, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = String(reader.result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  const fileInput = document.getElementById('vision-file');
  const fileLabel = document.getElementById('vision-file-label');
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (fileLabel) fileLabel.textContent = f ? f.name : 'Upload photo';
  });

  document.getElementById('vision-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = document.getElementById('vision-text').value.trim();
    let imageUrl = document.getElementById('vision-img').value.trim();
    const file = fileInput?.files?.[0];

    if (file) {
      try {
        imageUrl = await compressImageFile(file);
      } catch (err) {
        showToast('Could not read that photo.');
        return;
      }
    }

    if (!text && !imageUrl) {
      showToast('Add a caption, image URL, or upload a photo.');
      return;
    }

    const idx = state.vision.length;
    const maxZ = state.vision.reduce((m, v) => Math.max(m, v.z || 1), 1);
    state.vision.push({
      id: uid(),
      text,
      imageUrl,
      x: 16 + (idx % 3) * 235,
      y: 16 + Math.floor(idx / 3) * 245,
      z: maxZ + 1,
    });
    saveState();
    render();
    showToast('Added to vision board');
  });

  document.getElementById('vision-auto-arrange')?.addEventListener('click', () => {
    const canvas = document.getElementById('vision-canvas');
    const width = canvas ? canvas.clientWidth : 740;
    const cardW = 215;
    const gap = 18;
    const cols = Math.max(1, Math.floor((width - gap) / (cardW + gap)));
    state.vision.forEach((v, idx) => {
      v.x = gap + (idx % cols) * (cardW + gap);
      v.y = gap + Math.floor(idx / cols) * 250;
      v.z = idx + 1;
    });
    saveState();
    render();
    showToast('Board arranged');
  });

  const board = document.getElementById('vision-canvas');
  if (board) {
    board.querySelectorAll('[data-vision-card]').forEach(cardEl => {
      const id = cardEl.getAttribute('data-vision-card');
      let dragging = false;
      let startX = 0, startY = 0, origX = 0, origY = 0;

      const startDrag = (clientX, clientY, target) => {
        if (target.closest('button')) return;
        const item = state.vision.find(x => x.id === id);
        if (!item) return;
        dragging = true;
        const maxZ = state.vision.reduce((m, v) => Math.max(m, v.z || 1), 1);
        item.z = maxZ + 1;
        cardEl.style.zIndex = item.z;
        startX = clientX;
        startY = clientY;
        origX = parseFloat(cardEl.style.left) || 0;
        origY = parseFloat(cardEl.style.top) || 0;
      };

      const moveDrag = (clientX, clientY) => {
        if (!dragging) return;
        const maxW = Math.max(0, board.clientWidth - cardEl.offsetWidth);
        const maxH = Math.max(0, board.clientHeight - cardEl.offsetHeight);
        const nx = Math.max(0, Math.min(maxW, origX + (clientX - startX)));
        const ny = Math.max(0, Math.min(maxH, origY + (clientY - startY)));
        cardEl.style.left = `${Math.round(nx)}px`;
        cardEl.style.top = `${Math.round(ny)}px`;
      };

      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        const item = state.vision.find(x => x.id === id);
        if (item) {
          item.x = Math.round(parseFloat(cardEl.style.left) || 0);
          item.y = Math.round(parseFloat(cardEl.style.top) || 0);
          saveState();
        }
      };

      cardEl.addEventListener('mousedown', (e) => startDrag(e.clientX, e.clientY, e.target));
      window.addEventListener('mousemove', (e) => moveDrag(e.clientX, e.clientY));
      window.addEventListener('mouseup', endDrag);
      cardEl.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        startDrag(t.clientX, t.clientY, e.target);
      }, { passive: true });
      window.addEventListener('touchmove', (e) => {
        if (!dragging) return;
        const t = e.touches[0];
        moveDrag(t.clientX, t.clientY);
      }, { passive: true });
      window.addEventListener('touchend', endDrag);
    });
  }

  container.querySelectorAll('[data-vision-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const v = state.vision.find(x => x.id === btn.getAttribute('data-vision-edit'));
      if (!v) return;
      openEditPrompt('Edit vision card', v.text || '', (newText) => {
        v.text = newText;
        saveState();
        render();
      });
    });
  });

  container.querySelectorAll('[data-vision-delete]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-vision-delete');
      state.vision = state.vision.filter(x => x.id !== id);
      saveState();
      render();
    });
  });
}

/* ============================================================
   VIEW 6: YEAR IN DOTS
============================================================ */
function renderDots(container) {
  const yr = getCurrentYear();
  const moodMap = Object.fromEntries(MOODS.map(m => [m.id, m]));
  const monthsHTML = MONTH_NAMES.map((mName, mIdx) => {
    const days = new Date(yr, mIdx + 1, 0).getDate();
    const dots = [];
    for (let d = 1; d <= days; d++) {
      const key = `${yr}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const moodId = state.moods[key];
      const mood = moodId ? moodMap[moodId] : null;
      const bg = mood ? mood.color : 'rgba(255,255,255,0.75)';
      const title = `${mName} ${d}, ${yr}${mood ? ' — ' + mood.label : ''}`;
      dots.push(`<span title="${title}" class="w-3.5 h-3.5 rounded-full border border-white/90 inline-block" style="background:${bg}"></span>`);
    }
    return `
      <div class="rounded-2xl bg-white/60 border border-white p-3.5">
        <div class="text-xs font-semibold text-slate-600 mb-2">${mName}</div>
        <div class="flex flex-wrap gap-1.5">${dots.join('')}</div>
      </div>
    `;
  }).join('');

  const isLeapYear = (yr % 4 === 0 && yr % 100 !== 0) || (yr % 400 === 0);
  const totalDays = isLeapYear ? 366 : 365;

  container.innerHTML = `
    <section class="glass rounded-3xl p-5 sm:p-6 space-y-5">
      <div>
        <h1 class="font-serif text-3xl sm:text-4xl font-semibold text-ink">Year in dots</h1>
        <p class="text-sm text-slate-500 mt-1">All ${totalDays} days of ${yr} colored by your daily mood.</p>
      </div>
      <div class="flex flex-wrap gap-3 text-xs font-medium text-slate-600">
        ${MOODS.map(m => `
          <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/75 border border-white">
            <span class="w-2.5 h-2.5 rounded-full" style="background:${m.color}"></span>
            ${m.emoji} ${m.label}
          </span>
        `).join('')}
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        ${monthsHTML}
      </div>
    </section>
  `;
}

/* ============================================================
   VIEW 7: MONTHLY RESET
============================================================ */
function renderMonthlyReset(container) {
  const mKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const saved = state.monthlyResets[mKey] || { wins: '', letGo: '', focus: '' };

  container.innerHTML = `
    <section class="glass rounded-3xl p-6 space-y-5">
      <div>
        <h1 class="font-serif text-3xl sm:text-4xl font-semibold text-ink">Monthly reset</h1>
        <p class="text-sm text-slate-500 mt-1">Pause and set your intention for ${MONTH_NAMES[new Date().getMonth()]}.</p>
      </div>
      <form id="reset-form" class="space-y-4">
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Wins & moments I'm proud of</label>
          <textarea id="reset-wins" rows="3" placeholder="Write your wins..."
            class="w-full px-4 py-3 rounded-2xl bg-white/80 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300">${escapeHTML(saved.wins)}</textarea>
        </div>
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">What I'm letting go of</label>
          <textarea id="reset-letgo" rows="3" placeholder="Habits, worries, or distractions to drop..."
            class="w-full px-4 py-3 rounded-2xl bg-white/80 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300">${escapeHTML(saved.letGo)}</textarea>
        </div>
        <div>
          <label class="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">My main focus next month</label>
          <textarea id="reset-focus" rows="2" placeholder="One clear priority..."
            class="w-full px-4 py-3 rounded-2xl bg-white/80 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300">${escapeHTML(saved.focus)}</textarea>
        </div>
        <div class="flex justify-end">
          <button type="submit" class="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-500 text-white text-sm font-semibold shadow-sm">Save reflection</button>
        </div>
      </form>
    </section>
  `;

  document.getElementById('reset-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.monthlyResets[mKey] = {
      wins: document.getElementById('reset-wins').value,
      letGo: document.getElementById('reset-letgo').value,
      focus: document.getElementById('reset-focus').value,
    };
    saveState();
    showToast('Monthly reset saved');
  });
}

/* ============================================================
   VIEW 8: SETTINGS
============================================================ */
function renderSettings(container) {
  const notifPerm = getNotificationPermission();
  const darkOn = !!(state.settings && state.settings.darkMode);
  const remOn = !!(state.settings && state.settings.remindersEnabled);
  const remTime = (state.settings && state.settings.reminderTime) || '09:00';

  container.innerHTML = `
    <div class="space-y-5">
      <section class="glass rounded-3xl p-6 space-y-4">
        <h1 class="font-serif text-3xl sm:text-4xl font-semibold text-ink">Settings</h1>
        <form id="settings-profile-form" class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <label for="set-name" class="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Your Name</label>
            <input id="set-name" type="text" required maxlength="40" value="${escapeHTML(state.profile.name)}"
              class="w-full px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          </div>
          <div>
            <label for="set-word" class="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Word for ${getCurrentYear()}</label>
            <input id="set-word" type="text" required maxlength="30" value="${escapeHTML(state.profile.word2027)}"
              class="w-full px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          </div>
          <div class="sm:col-span-2 flex justify-end">
            <button type="submit" class="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-xs font-semibold shadow-sm">Save profile</button>
          </div>
        </form>
      </section>

      <section class="glass rounded-3xl p-6 space-y-4">
        <h2 class="font-serif text-xl font-semibold text-ink">Appearance</h2>
        <div class="flex items-center justify-between gap-4">
          <div>
            <div class="text-sm font-semibold text-ink">Dark mode</div>
            <div class="text-xs text-slate-500">Switch between light frosted glass and a calm dark blue/purple theme.</div>
          </div>
          <button id="toggle-dark-mode" type="button" role="switch" aria-checked="${darkOn}"
            class="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition ${darkOn ? 'bg-indigo-500' : 'bg-slate-300'}">
            <span class="inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${darkOn ? 'translate-x-6' : 'translate-x-1'}"></span>
          </button>
        </div>
      </section>

      <section class="glass rounded-3xl p-6 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-serif text-xl font-semibold text-ink">Reminders & notifications</h2>
            <p class="text-xs text-slate-500 mt-0.5">
              Browser status: <b class="text-ink capitalize">${notifPerm}</b>
            </p>
          </div>
          <button id="toggle-reminders" type="button" role="switch" aria-checked="${remOn}"
            class="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition ${remOn ? 'bg-indigo-500' : 'bg-slate-300'}">
            <span class="inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${remOn ? 'translate-x-6' : 'translate-x-1'}"></span>
          </button>
        </div>
        <div class="flex flex-wrap items-end gap-3">
          <div>
            <label for="reminder-time-input" class="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">Daily reminder time</label>
            <input id="reminder-time-input" type="time" value="${escapeHTML(remTime)}"
              class="px-4 py-2 rounded-2xl bg-white/85 border border-white text-sm text-ink focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          </div>
          <button id="request-notif-btn" type="button"
            class="px-4 py-2.5 rounded-2xl bg-white/85 border border-white text-xs font-semibold text-indigo-600 shadow-sm hover:opacity-90">
            Allow notifications
          </button>
          <button id="test-notif-btn" type="button"
            class="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white text-xs font-semibold shadow-sm hover:opacity-95">
            Send test reminder
          </button>
        </div>
        <p class="text-[11px] text-slate-500">Note: Chrome/browser reminders trigger automatically when this planner tab is open at your chosen time.</p>
      </section>

      <section class="glass rounded-3xl p-6 space-y-4">
        <h2 class="font-serif text-xl font-semibold text-ink">Account & security</h2>
        <p class="text-xs text-slate-500">Signed in as <b class="text-ink">${escapeHTML(state.auth?.email || 'Not set')}</b></p>
        <div class="flex flex-wrap gap-3">
          <button id="sign-out-btn" type="button" class="px-5 py-2.5 rounded-2xl bg-white/85 border border-white text-xs font-semibold text-ink shadow-sm">Sign out</button>
          <button id="send-monthly-doc-btn" type="button" class="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-500 text-white text-xs font-semibold shadow-sm">Download & email this month's document</button>
        </div>
      </section>

      <section class="glass rounded-3xl p-6 space-y-4">
        <h2 class="font-serif text-xl font-semibold text-ink">Backup & data</h2>
        <div class="flex flex-wrap gap-3">
          <button id="export-json-btn" type="button" class="px-5 py-2.5 rounded-2xl bg-white/85 border border-white text-xs font-semibold text-ink shadow-sm">Export JSON backup</button>
          <label class="px-5 py-2.5 rounded-2xl bg-white/85 border border-white text-xs font-semibold text-ink shadow-sm cursor-pointer">
            Import JSON backup
            <input id="import-json-input" type="file" accept=".json,application/json" class="hidden" />
          </label>
          <button id="clear-data-btn" type="button" class="px-5 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-600">Reset all data</button>
        </div>
      </section>
    </div>
  `;

  document.getElementById('settings-profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.profile.name = document.getElementById('set-name').value.trim();
    state.profile.word2027 = document.getElementById('set-word').value.trim();
    saveState();
    render();
    showToast('Profile updated');
  });

  document.getElementById('toggle-dark-mode').addEventListener('click', () => {
    if (!state.settings) state.settings = {};
    state.settings.darkMode = !state.settings.darkMode;
    saveState();
    applyTheme();
    render();
    showToast(state.settings.darkMode ? 'Dark mode on' : 'Dark mode off');
  });

  document.getElementById('toggle-reminders').addEventListener('click', async () => {
    if (!state.settings) state.settings = {};
    const nextVal = !state.settings.remindersEnabled;
    if (nextVal && getNotificationPermission() !== 'granted') {
      const granted = await requestNotificationPermission();
      if (!granted) {
        render();
        return;
      }
    }
    state.settings.remindersEnabled = nextVal;
    saveState();
    render();
    showToast(nextVal ? 'Daily reminders enabled' : 'Daily reminders turned off');
  });

  document.getElementById('reminder-time-input').addEventListener('change', (e) => {
    if (!state.settings) state.settings = {};
    state.settings.reminderTime = e.target.value || '09:00';
    saveState();
    showToast(`Reminder time set to ${state.settings.reminderTime}`);
  });

  document.getElementById('request-notif-btn').addEventListener('click', async () => {
    await requestNotificationPermission();
    render();
  });

  document.getElementById('test-notif-btn').addEventListener('click', async () => {
    if (getNotificationPermission() !== 'granted') {
      const granted = await requestNotificationPermission();
      if (!granted) return;
    }
    const sent = sendBrowserNotification(
      `${getCurrentYear()} Life Planner`,
      'Your notifications are working!'
    );
    showToast(sent ? 'Test notification sent!' : 'Could not send notification.');
  });

  document.getElementById('sign-out-btn').addEventListener('click', async () => {
    const bridge = window.__FIREBASE_BRIDGE__;
    if (bridge && fbAuth && fbAuth.currentUser) {
      try {
        await bridge.signOut(fbAuth);
      } catch (err) {
        // Continue local sign-out even if offline
      }
    }
    state.auth.signedIn = false;
    saveState();
    checkOnboarding();
  });

  document.getElementById('send-monthly-doc-btn').addEventListener('click', () => {
    const now = new Date();
    exportMonthlyDocument(now.getFullYear(), now.getMonth(), true);
  });

  document.getElementById('export-json-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${getCurrentYear()}-planner-backup-${getTodayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('import-json-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const base = createEmptyState();
        state = { ...base, ...parsed };
        saveState();
        checkOnboarding();
        render();
        showToast('Backup imported');
      } catch (err) {
        showToast('Invalid JSON backup file');
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('clear-data-btn').addEventListener('click', () => {
    openModal(`
      <h3 class="font-serif text-xl font-semibold text-ink mb-2">Reset all data?</h3>
      <p class="text-sm text-slate-500 mb-5">This will clear all saved plans, habits, goals, health logs, and profile settings on this device.</p>
      <div class="flex justify-end gap-2">
        <button id="clear-cancel" type="button" class="px-4 py-2 rounded-xl bg-white/80 text-xs font-semibold text-slate-600">Cancel</button>
        <button id="clear-confirm" type="button" class="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold">Yes, reset</button>
      </div>
    `, (body, close) => {
      body.querySelector('#clear-cancel').addEventListener('click', close);
      body.querySelector('#clear-confirm').addEventListener('click', () => {
        state = createEmptyState();
        saveState();
        close();
        checkOnboarding();
        render();
      });
    });
  });
}

/* ============================================================
   MAIN VIEW ROUTER & BOOT
============================================================ */
function render() {
  updateSidebarMeta();
  renderNav();
  const main = document.getElementById('app-main');
  if (!main) return;

  switch (currentView) {
    case 'today': renderToday(main); break;
    case 'calendar': renderCalendar(main); break;
    case 'health': renderHealth(main); break;
    case 'goals': renderGoals(main); break;
    case 'vision': renderVision(main); break;
    case 'dots': renderDots(main); break;
    case 'reset': renderMonthlyReset(main); break;
    case 'settings': renderSettings(main); break;
    default: renderToday(main);
  }
}

applyTheme();
checkOnboarding();
render();
checkEndOfMonthReport();
checkDailyReminder();
initFirebaseSync();

setInterval(() => {
  const nowKey = getTodayKey();
  if (nowKey !== lastActiveDate) {
    lastActiveDate = nowKey;
    checkEndOfMonthReport();
    render();
    showToast('New day — your water glass is reset to 0 / 8');
  }
  checkDailyReminder();
}, 60000);

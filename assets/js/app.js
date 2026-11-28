const DEFAULT_PASSWORDS = {
  kecamatan: "2027",
  mulyorejo: "1111",
  kalijudan: "2222",
  kejawan: "3333",
  sutorejo: "4444",
  kalisari: "5555",
  manyar: "6666"
};

const USER_META = {
  kecamatan: { role: "kecamatan", kelurahan: null, label: "Tim Verifikator Kecamatan Mulyorejo" },
  mulyorejo: { role: "kelurahan", kelurahan: "Mulyorejo", label: "Operator Kelurahan Mulyorejo" },
  kalijudan: { role: "kelurahan", kelurahan: "Kalijudan", label: "Operator Kelurahan Kalijudan" },
  kejawan: { role: "kelurahan", kelurahan: "Kejawan Putih Tambak", label: "Operator Kelurahan Kejawan Putih Tambak" },
  sutorejo: { role: "kelurahan", kelurahan: "Dukuh Sutorejo", label: "Operator Kelurahan Dukuh Sutorejo" },
  kalisari: { role: "kelurahan", kelurahan: "Kalisari", label: "Operator Kelurahan Kalisari" },
  manyar: { role: "kelurahan", kelurahan: "Manyar Sabrangan", label: "Operator Kelurahan Manyar Sabrangan" }
};

const KELURAHAN_LIST = [
  "Mulyorejo",
  "Kalijudan",
  "Kejawan Putih Tambak",
  "Dukuh Sutorejo",
  "Kalisari",
  "Manyar Sabrangan"
];

const STATUS_LIST = [
  "Menjadi Bahan Pertimbangan",
  "Menjadi Prioritas"
];

const API_BASE = "api";

function createDefaultKelurahanSigners(kelurahan) {
  return [
    { kelurahan, nama: `Lurah ${kelurahan}`, jabatan: `Lurah ${kelurahan}`, nip: "Kecamatan Mulyorejo", selected: true },
    { kelurahan, nama: `Ketua LPMK ${kelurahan}`, jabatan: `Ketua LPMK ${kelurahan}`, nip: "Unsur Masyarakat", selected: true },
    { kelurahan, nama: `Koordinator RW ${kelurahan}`, jabatan: `Perwakilan Forum RW ${kelurahan}`, nip: "Unsur RW", selected: true }
  ];
}

const DB_NAME = "MusrenbangMulyorejoDB";
const STORE_NAME = "usulan_rw";
const SIGNER_STORE = "ba_signers_kelurahan";
let db;
let allData = [];
let signersData = [];
let currentUser = null;
let activeKelFilter = "Semua";
let activeStatusFilter = "Semua";
let viewYear = "2027";
let activeInputYear = "2027";
let compressedPhotoBase64 = "";

let selectedUsulanIds = new Set();
let currentPaginatedIds = [];
let pendingDeleteIds = [];

let currentPage = 1;
let pageSize = 5;

let pickerMap = null;
let pickerMarker = null;
let tempPickedCoords = "-7.265757, 112.785123";

function normalizeStatus(st) {
  if (st === "Menjadi Prioritas" || st === "Prioritas Kecamatan") return "Menjadi Prioritas";
  return "Menjadi Bahan Pertimbangan";
}

function isInputAllowedForYear(yearToCheck = viewYear) {
  return String(yearToCheck) === String(activeInputYear);
}

// HELPER REQUEST KE ENDPOINT API PHP
async function apiRequest(endpoint, options = {}) {
  const response = await fetch(`${API_BASE}/${endpoint}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    ...options
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.message || `Gagal terhubung ke server (${response.status})`);
  }
  return payload;
}

// SINKRONISASI CACHE LOKAL INDEXEDDB
function syncLocalCache(storeName, items) {
  if (!db) return;
  try {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    items.forEach(item => store.put(item));
  } catch {
    // Abaikan jika browser membatasi IndexedDB
  }
}

function readLocalCache(storeName) {
  return new Promise((resolve) => {
    if (!db) return resolve([]);
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

// NORMALISASI FORMAT RECORD DARI SERVER MYSQL
function mapServerUsulan(row) {
  const urgensi = Number(row.urgensi ?? 65);
  const dampak = Number(row.dampak ?? 70);
  const kesiapan = Number(row.kesiapan ?? 100);
  return {
    id: Number(row.id),
    tahun: String(row.tahun || "2027"),
    kelurahan: String(row.kelurahan || ""),
    rw: String(row.rw || ""),
    rt: String(row.rt || ""),
    bidang: String(row.bidang || "Saluran & Drainase"),
    judul: String(row.judul || ""),
    lokasi: String(row.lokasi || ""),
    urgensi,
    dampak,
    kesiapan,
    skor: row.skor !== undefined ? Number(row.skor) : hitungSkorUrgensi(urgensi, dampak, kesiapan),
    status: normalizeStatus(row.status),
    perhatianKecamatan: Boolean(Number(row.perhatian_kecamatan ?? row.perhatianKecamatan ?? 0)),
    catatanKecamatan: String(row.catatan_kecamatan ?? row.catatanKecamatan ?? ""),
    koordinat: String(row.koordinat || ""),
    foto: String(row.foto || ""),
    anggaran: Number(row.anggaran || 0),
    pengusul: String(row.pengusul || ""),
    tanggal: String(row.tanggal || "")
  };
}

function mapServerSigner(row) {
  return {
    id: Number(row.id),
    kelurahan: String(row.kelurahan || ""),
    nama: String(row.nama || ""),
    jabatan: String(row.jabatan || ""),
    nip: String(row.nip || ""),
    selected: Boolean(Number(row.selected ?? 1))
  };
}

// PENGATURAN TAHUN ANGGARAN AKTIF (DARI SERVER)
async function initYears() {
  activeInputYear = localStorage.getItem("musrenbang_active_input_year") || "2027";
  viewYear = localStorage.getItem("musrenbang_view_year") || activeInputYear;

  try {
    const res = await apiRequest("usulan.php?action=get_settings");
    if (res.settings?.active_input_year) {
      activeInputYear = String(res.settings.active_input_year);
      localStorage.setItem("musrenbang_active_input_year", activeInputYear);
      if (!localStorage.getItem("musrenbang_view_year")) {
        viewYear = activeInputYear;
      }
    }
  } catch {
    // Gunakan fallback localStorage jika server belum merespons
  }

  const activeSelect = document.getElementById("setting-active-input-year-select");
  const viewSelect = document.getElementById("setting-year-select");
  if (activeSelect) activeSelect.value = activeInputYear;
  if (viewSelect) viewSelect.value = viewYear;
  updateYearLabelsAndLocks();
}

async function changeActiveInputYear(yearVal) {
  if (!currentUser || currentUser.role !== "kecamatan") return;
  const newYear = String(yearVal || "2027");

  try {
    await apiRequest("usulan.php?action=set_active_year", {
      method: "POST",
      body: JSON.stringify({ activeInputYear: newYear })
    });

    activeInputYear = newYear;
    localStorage.setItem("musrenbang_active_input_year", activeInputYear);

    viewYear = activeInputYear;
    localStorage.setItem("musrenbang_view_year", viewYear);
    const viewSelect = document.getElementById("setting-year-select");
    if (viewSelect) viewSelect.value = viewYear;

    selectedUsulanIds.clear();
    currentPage = 1;
    updateYearLabelsAndLocks();
    await loadData();
  } catch (err) {
    alert(`Gagal menyimpan Tahun Anggaran Aktif ke server: ${err.message}`);
  }
}

async function changeViewYear(yearVal) {
  viewYear = String(yearVal || activeInputYear);
  localStorage.setItem("musrenbang_view_year", viewYear);
  selectedUsulanIds.clear();
  currentPage = 1;
  updateYearLabelsAndLocks();
  await loadData();
}

function updateYearLabelsAndLocks() {
  const isEditable = isInputAllowedForYear(viewYear);
  document.getElementById("header-year-pill").textContent = isEditable
    ? `TA ${viewYear} • Aktif`
    : `TA ${viewYear} • Arsip`;

  const sebaranSub = document.getElementById("sebaran-year-subtitle");
  if (sebaranSub) sebaranSub.textContent = `Rekapitulasi usulan tingkat RW • TA ${viewYear}`;
  const rekapSub = document.getElementById("rekap-status-subtitle");
  if (rekapSub) rekapSub.textContent = `Tahapan verifikasi usulan & atensi kecamatan • TA ${viewYear}`;

  const readonlyBanner = document.getElementById("readonly-year-banner");
  const fabBtn = document.getElementById("fab-input-btn");

  if (readonlyBanner && fabBtn) {
    if (!isEditable) {
      readonlyBanner.style.display = "block";
      readonlyBanner.innerHTML = `🔒 <b>Mode Lihat Saja (Read-Only):</b> Tahun Anggaran aktif untuk penginputan saat ini adalah <b>TA ${activeInputYear}</b>. Pada <b>TA ${viewYear}</b> Anda hanya dapat melihat, merekap, dan mencetak data.`;
      fabBtn.classList.add("locked");
      fabBtn.textContent = `🔒 Input Terkunci (TA Aktif: ${activeInputYear})`;
    } else {
      readonlyBanner.style.display = "none";
      fabBtn.classList.remove("locked");
      fabBtn.textContent = `+ Input Usulan`;
    }
  }
}

// CADANGAN & RESTORE DATABASE (.CSV / .JSON) LANGSUNG KE SERVER
function showRestoreStatus(msg, isSuccess = true) {
  const box = document.getElementById("restore-status-box");
  if (!box) return;
  box.style.display = "block";
  box.style.borderColor = isSuccess ? "var(--primary)" : "var(--danger)";
  box.style.color = isSuccess ? "var(--text-main)" : "var(--danger)";
  box.innerHTML = msg;
}

function downloadFullBackupJSON() {
  if (!currentUser || currentUser.role !== "kecamatan") return;
  const payload = {
    app: "e-Musrenbang Kecamatan Mulyorejo",
    exportedAt: new Date().toISOString(),
    activeInputYear,
    viewYear,
    usulan_rw: allData,
    ba_signers_kelurahan: signersData
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Backup_DB_Musrenbang_Mulyorejo_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  showRestoreStatus(`✅ Backup <b>.JSON</b> berhasil diunduh (${allData.length} usulan, ${signersData.length} penanda tangan BA).`);
}

function downloadFullBackupCSV() {
  if (!currentUser || currentUser.role !== "kecamatan") return;
  const headers = [
    "id", "tahun", "kelurahan", "rw", "rt", "bidang", "judul", "lokasi",
    "urgensi", "dampak", "kesiapan", "skor", "status", "perhatianKecamatan",
    "catatanKecamatan", "koordinat", "foto", "anggaran", "pengusul", "tanggal"
  ];
  const rows = allData.map(d => [
    d.id || "",
    `"${String(d.tahun || activeInputYear).replace(/"/g, '""')}"`,
    `"${String(d.kelurahan || "").replace(/"/g, '""')}"`,
    `"${String(d.rw || "").replace(/"/g, '""')}"`,
    `"${String(d.rt || "").replace(/"/g, '""')}"`,
    `"${String(d.bidang || "").replace(/"/g, '""')}"`,
    `"${String(d.judul || "").replace(/"/g, '""')}"`,
    `"${String(d.lokasi || "").replace(/"/g, '""')}"`,
    Number(d.urgensi || 65),
    Number(d.dampak || 70),
    Number(d.kesiapan || 100),
    Number(d.skor || 70),
    `"${normalizeStatus(d.status).replace(/"/g, '""')}"`,
    Boolean(d.perhatianKecamatan),
    `"${String(d.catatanKecamatan || "").replace(/"/g, '""')}"`,
    `"${String(d.koordinat || "").replace(/"/g, '""')}"`,
    `"${String(d.foto || "").replace(/"/g, '""')}"`,
    Number(d.anggaran || 0),
    `"${String(d.pengusul || "").replace(/"/g, '""')}"`,
    `"${String(d.tanggal || "").replace(/"/g, '""')}"`
  ]);

  const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Backup_DB_Usulan_Musrenbang_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  showRestoreStatus(`✅ Backup <b>.CSV</b> berhasil diunduh (${allData.length} baris data usulan siap di-import kembali).`);
}

function parseCSVText(text) {
  const cleanText = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cur);
        cur = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && next === "\n") i++;
        row.push(cur);
        if (row.some(cell => cell.trim() !== "")) rows.push(row);
        row = [];
        cur = "";
      } else {
        cur += ch;
      }
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    if (row.some(cell => cell.trim() !== "")) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map(h => h.trim());
  return rows.slice(1).map(r => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] !== undefined ? r[idx] : "";
    });
    return obj;
  });
}

function normalizeImportedUsulan(raw) {
  const urgensi = Number(raw.urgensi) || 65;
  const dampak = Number(raw.dampak) || 70;
  const kesiapan = Number(raw.kesiapan) || 100;
  const skor = raw.skor !== undefined && raw.skor !== ""
    ? Number(raw.skor)
    : hitungSkorUrgensi(urgensi, dampak, kesiapan);
  const anggaranClean = String(raw.anggaran || "0").replace(/\D/g, "");
  const attnRaw = String(raw.perhatianKecamatan ?? raw.perhatian_kecamatan ?? "false").toLowerCase();

  return {
    tahun: String(raw.tahun || activeInputYear || "2027"),
    kelurahan: String(raw.kelurahan || "Mulyorejo").trim(),
    rw: String(raw.rw || "RW 01").trim(),
    rt: String(raw.rt || "").trim(),
    bidang: String(raw.bidang || "Saluran & Drainase").trim(),
    judul: String(raw.judul || "Usulan Warga").trim(),
    lokasi: String(raw.lokasi || "-").trim(),
    urgensi,
    dampak,
    kesiapan,
    skor,
    status: normalizeStatus(raw.status),
    perhatianKecamatan: attnRaw === "true" || attnRaw === "1" || attnRaw.includes("ya"),
    catatanKecamatan: String(raw.catatanKecamatan ?? raw.catatan_kecamatan ?? "").trim(),
    koordinat: String(raw.koordinat || "").trim(),
    foto: String(raw.foto ?? raw.foto_base64 ?? "").trim(),
    anggaran: parseInt(anggaranClean || "0", 10),
    pengusul: String(raw.pengusul || "Warga").trim(),
    tanggal: String(raw.tanggal || new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })).trim()
  };
}

function handleRestoreFile(event) {
  if (!currentUser || currentUser.role !== "kecamatan") return;
  const file = event.target.files[0];
  if (!file) return;

  const mode = document.getElementById("restore-mode-select")?.value || "merge";
  const fileName = file.name.toLowerCase();
  const reader = new FileReader();

  reader.onload = async (e) => {
    try {
      const content = e.target.result;
      let importedUsulan = [];
      let importedSigners = [];

      if (fileName.endsWith(".json")) {
        const parsed = JSON.parse(content);
        const rawList = Array.isArray(parsed) ? parsed : (parsed.usulan_rw || []);
        importedUsulan = rawList.map(normalizeImportedUsulan);
        if (!Array.isArray(parsed) && Array.isArray(parsed.ba_signers_kelurahan)) {
          importedSigners = parsed.ba_signers_kelurahan.map(s => ({
            kelurahan: s.kelurahan,
            nama: s.nama,
            jabatan: s.jabatan,
            nip: s.nip || "",
            selected: s.selected !== false
          }));
        }
      } else {
        const parsedRows = parseCSVText(content);
        importedUsulan = parsedRows.map(normalizeImportedUsulan);
      }

      if (importedUsulan.length === 0) {
        showRestoreStatus("⚠️ File tidak berisi data usulan yang valid untuk di-impor.", false);
        event.target.value = "";
        return;
      }

      const confirmMsg = mode === "replace"
        ? `Mode TIMPA SEMUA DATA aktif. Data usulan di server saat ini akan diganti oleh ${importedUsulan.length} data dari file "${file.name}". Lanjutkan?`
        : `Impor ${importedUsulan.length} data usulan dari file "${file.name}" ke database server?`;

      if (!confirm(confirmMsg)) {
        event.target.value = "";
        return;
      }

      await apiRequest("usulan.php?action=bulk_import", {
        method: "POST",
        body: JSON.stringify({
          mode,
          usulan_rw: importedUsulan,
          ba_signers_kelurahan: importedSigners
        })
      });

      event.target.value = "";
      selectedUsulanIds.clear();
      await loadData();
      if (importedSigners.length > 0 && mode === "replace") {
        await loadSigners();
      }
      showRestoreStatus(`✅ Berhasil me-restore <b>${importedUsulan.length} usulan</b> ke database server dari file <b>${file.name}</b> (Mode: ${mode === "replace" ? "Timpa Data" : "Gabungkan"}).`);
    } catch (err) {
      showRestoreStatus(`❌ Gagal memulihkan data ke server: ${err.message}`, false);
      event.target.value = "";
    }
  };

  reader.readAsText(file, "UTF-8");
}

// PASSWORD MANAGEMENT LANGSUNG KE SERVER
async function changeKelurahanPassword(e) {
  e.preventDefault();
  const key = document.getElementById("pwd-kelurahan-select").value;
  const newPass = document.getElementById("pwd-new-input").value.trim();
  if (!newPass) return;

  try {
    await apiRequest("auth.php?action=change_password", {
      method: "POST",
      body: JSON.stringify({ username: key, password: newPass })
    });
    document.getElementById("pwd-new-input").value = "";
    alert(`Password untuk ${USER_META[key].label} berhasil diperbarui di server.`);
  } catch (err) {
    alert(`Gagal memperbarui password: ${err.message}`);
  }
}

async function resetKelurahanPassword() {
  const key = document.getElementById("pwd-kelurahan-select").value;
  const defaultPwd = DEFAULT_PASSWORDS[key];
  if (!confirm(`Reset password ${USER_META[key].label} ke default (${defaultPwd})?`)) return;

  try {
    await apiRequest("auth.php?action=change_password", {
      method: "POST",
      body: JSON.stringify({ username: key, password: defaultPwd })
    });
    alert(`Password ${USER_META[key].label} direset ke default: ${defaultPwd}`);
  } catch (err) {
    alert(`Gagal mereset password: ${err.message}`);
  }
}

// TEMA SIMPLE
function setTheme(themeName) {
  document.body.setAttribute("data-theme", themeName);
  localStorage.setItem("musrenbang_theme", themeName);
  document.querySelectorAll(".theme-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.theme === themeName);
  });
}

function initTheme() {
  const savedTheme = localStorage.getItem("musrenbang_theme") || "hijau";
  setTheme(savedTheme);
}

// AUTHENTICATION KE API/AUTH.PHP
function syncUsernameFromSelect() {
  const val = document.getElementById("login-account-select").value;
  if (val) {
    document.getElementById("login-username").value = val;
  }
}

function fillDemoLogin(username, pass) {
  document.getElementById("login-account-select").value = username;
  document.getElementById("login-username").value = username;
  document.getElementById("login-password").value = pass;
  document.getElementById("login-error").style.display = "none";
}

async function handleLogin(e) {
  e.preventDefault();
  const uname = document.getElementById("login-username").value.trim().toLowerCase();
  const pass = document.getElementById("login-password").value.trim();
  const errEl = document.getElementById("login-error");
  errEl.style.display = "none";

  try {
    const res = await apiRequest("auth.php?action=login", {
      method: "POST",
      body: JSON.stringify({ username: uname, password: pass })
    });

    currentUser = res.user;
    sessionStorage.setItem("musrenbang_session", JSON.stringify(currentUser));
    await applyUserSession();
  } catch (err) {
    errEl.textContent = err.message || "Username atau PIN/Password tidak sesuai.";
    errEl.style.display = "block";
  }
}

function logout() {
  currentUser = null;
  selectedUsulanIds.clear();
  sessionStorage.removeItem("musrenbang_session");
  document.getElementById("app-shell").style.display = "none";
  document.getElementById("login-screen").style.display = "flex";
  document.getElementById("login-password").value = "";
}

async function applyUserSession() {
  document.getElementById("login-screen").style.display = "none";
  document.getElementById("app-shell").style.display = "block";
  document.getElementById("active-user-label").textContent = currentUser.label;

  const badgeEl = document.getElementById("active-role-badge");
  const printScopeGroup = document.getElementById("print-scope-group");
  const pwdSelect = document.getElementById("pwd-kelurahan-select");
  const sigKelSelect = document.getElementById("sig-kelurahan");
  const activeInputYearGroup = document.getElementById("active-input-year-group");
  const backupRestoreCard = document.getElementById("card-backup-restore-db");
  const rekapScopePill = document.getElementById("rekap-scope-pill");

  selectedUsulanIds.clear();

  if (currentUser.role === "kecamatan") {
    badgeEl.textContent = "Verifikator Kecamatan";
    badgeEl.className = "role-badge kecamatan";
    document.getElementById("header-subtitle").textContent = "Kecamatan Mulyorejo • Mode Verifikasi";
    document.getElementById("hero-scope-label").textContent = "Total Aspirasi Se-Kecamatan";
    document.getElementById("hero-scope-badge").textContent = "6 Kelurahan";
    document.getElementById("card-sebaran-kelurahan").style.display = "block";
    document.getElementById("kecamatan-auto-analysis").style.display = "block";
    activeInputYearGroup.style.display = "block";
    if (backupRestoreCard) backupRestoreCard.style.display = "block";
    if (rekapScopePill) rekapScopePill.textContent = "Se-Kecamatan";
    printScopeGroup.style.display = "block";
    pwdSelect.disabled = false;
    sigKelSelect.disabled = false;
    activeKelFilter = "Semua";
  } else {
    badgeEl.textContent = "Kelurahan " + currentUser.kelurahan;
    badgeEl.className = "role-badge";
    document.getElementById("header-subtitle").textContent = `Kelurahan ${currentUser.kelurahan} • Mulyorejo`;
    document.getElementById("hero-scope-label").textContent = `Aspirasi Kel. ${currentUser.kelurahan}`;
    document.getElementById("hero-scope-badge").textContent = "Wilayah Kelurahan";
    document.getElementById("card-sebaran-kelurahan").style.display = "none";
    document.getElementById("kecamatan-auto-analysis").style.display = "none";
    activeInputYearGroup.style.display = "none";
    if (backupRestoreCard) backupRestoreCard.style.display = "none";
    if (rekapScopePill) rekapScopePill.textContent = `Kel. ${currentUser.kelurahan}`;
    printScopeGroup.style.display = "none";
    pwdSelect.value = currentUser.username;
    pwdSelect.disabled = true;
    sigKelSelect.value = currentUser.kelurahan;
    sigKelSelect.disabled = true;
    activeKelFilter = currentUser.kelurahan;
  }

  await initYears();
  currentPage = 1;
  await Promise.all([loadData(), loadSigners()]);
}

function hitungSkorUrgensi(urgensi, dampak, kesiapan) {
  const u = Number(urgensi) || 65;
  const d = Number(dampak) || 70;
  const k = Number(kesiapan) || 100;
  return Math.round(u * 0.4 + d * 0.35 + k * 0.25);
}

function getKategoriSkor(skor) {
  if (skor >= 80) return "Sangat Prioritas";
  if (skor >= 60) return "Prioritas Menengah";
  return "Prioritas Dasar";
}

function updateScorePreview() {
  const u = document.getElementById("inp-urgensi").value;
  const d = document.getElementById("inp-dampak").value;
  const k = document.getElementById("inp-kesiapan").value;
  const skor = hitungSkorUrgensi(u, d, k);
  document.getElementById("score-preview-val").textContent = `${skor} / 100`;
  document.getElementById("score-label-desc").textContent = getKategoriSkor(skor);
}

// INISIALISASI CACHE LOKAL + SESSION
function initDB() {
  initTheme();
  const request = indexedDB.open(DB_NAME, 6);
  request.onupgradeneeded = (e) => {
    db = e.target.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
    }
    if (!db.objectStoreNames.contains(SIGNER_STORE)) {
      db.createObjectStore(SIGNER_STORE, { keyPath: "id", autoIncrement: true });
    }
  };
  request.onsuccess = async (e) => {
    db = e.target.result;
    const savedSession = sessionStorage.getItem("musrenbang_session");
    if (savedSession) {
      currentUser = JSON.parse(savedSession);
      await applyUserSession();
    }
  };
}

// MEMBACA DATA USULAN LANGSUNG DARI API/USULAN.PHP
async function loadData() {
  if (!currentUser) return;
  try {
    const query = new URLSearchParams();
    if (currentUser.role === "kelurahan" && currentUser.kelurahan) {
      query.set("kelurahan", currentUser.kelurahan);
    }

    const res = await apiRequest(`usulan.php?${query.toString()}`);
    allData = (res.data || [])
      .map(mapServerUsulan)
      .sort((a, b) => (b.skor - a.skor) || (Number(b.perhatianKecamatan) - Number(a.perhatianKecamatan)) || (b.id - a.id));

    syncLocalCache(STORE_NAME, allData);
  } catch {
    const cached = await readLocalCache(STORE_NAME);
    allData = cached
      .map(mapServerUsulan)
      .sort((a, b) => (b.skor - a.skor) || (Number(b.perhatianKecamatan) - Number(a.perhatianKecamatan)) || (b.id - a.id));
  }

  const validIds = new Set(allData.map(d => d.id));
  selectedUsulanIds.forEach(id => {
    if (!validIds.has(id)) selectedUsulanIds.delete(id);
  });

  renderAll();
}

// PENANDA TANGAN BERITA ACARA LANGSUNG KE API/SIGNERS.PHP
async function ensureDefaultSignersSeeded(kelurahan) {
  const existing = signersData.filter(s => s.kelurahan === kelurahan);
  if (existing.length > 0) return;

  const defaults = createDefaultKelurahanSigners(kelurahan);
  for (const def of defaults) {
    await apiRequest("signers.php", {
      method: "POST",
      body: JSON.stringify(def)
    });
  }
}

async function loadSigners() {
  try {
    const res = await apiRequest("signers.php");
    signersData = (res.data || []).map(mapServerSigner);
    syncLocalCache(SIGNER_STORE, signersData);
  } catch {
    const cached = await readLocalCache(SIGNER_STORE);
    signersData = cached.map(mapServerSigner);
  }
  renderSignersList();
}

function getSelectedSignerKelurahan() {
  if (currentUser && currentUser.role === "kelurahan") {
    return currentUser.kelurahan;
  }
  return document.getElementById("sig-kelurahan")?.value || KELURAHAN_LIST[0];
}

function getSignersForKelurahan(kelurahan) {
  const customList = signersData.filter(s => s.kelurahan === kelurahan);
  if (customList.length > 0) return customList;
  return createDefaultKelurahanSigners(kelurahan);
}

async function toggleSignerSelection(id, isChecked) {
  try {
    await apiRequest("signers.php", {
      method: "PUT",
      body: JSON.stringify({ id, selected: Boolean(isChecked) })
    });
    await loadSigners();
  } catch (err) {
    alert(`Gagal memperbarui pilihan penanda tangan: ${err.message}`);
  }
}

async function selectAllSignersForKelurahan(selectState) {
  const kelurahan = getSelectedSignerKelurahan();
  try {
    await ensureDefaultSignersSeeded(kelurahan);
    await apiRequest("signers.php?action=select_all", {
      method: "PUT",
      body: JSON.stringify({ kelurahan, selected: Boolean(selectState) })
    });
    await loadSigners();
  } catch (err) {
    alert(`Gagal memperbarui pilihan penanda tangan: ${err.message}`);
  }
}

async function addSigner(e) {
  e.preventDefault();
  const kelurahan = getSelectedSignerKelurahan();
  const nama = document.getElementById("sig-nama").value.trim();
  const jabatan = document.getElementById("sig-jabatan").value.trim();
  const nip = document.getElementById("sig-nip").value.trim();
  if (!kelurahan || !nama || !jabatan) return;

  try {
    await ensureDefaultSignersSeeded(kelurahan);
    await apiRequest("signers.php", {
      method: "POST",
      body: JSON.stringify({ kelurahan, nama, jabatan, nip, selected: true })
    });
    document.getElementById("sig-nama").value = "";
    document.getElementById("sig-jabatan").value = "";
    document.getElementById("sig-nip").value = "";
    await loadSigners();
  } catch (err) {
    alert(`Gagal menambah penanda tangan BA: ${err.message}`);
  }
}

async function deleteSigner(id) {
  try {
    await apiRequest("signers.php", {
      method: "DELETE",
      body: JSON.stringify({ id })
    });
    await loadSigners();
  } catch (err) {
    alert(`Gagal menghapus penanda tangan BA: ${err.message}`);
  }
}

async function resetKelurahanSigners() {
  const kelurahan = getSelectedSignerKelurahan();
  if (!confirm(`Kembalikan daftar penanda tangan BA untuk Kelurahan ${kelurahan} ke pengaturan default?`)) return;

  try {
    await apiRequest("signers.php?action=reset_kelurahan", {
      method: "POST",
      body: JSON.stringify({
        kelurahan,
        defaults: createDefaultKelurahanSigners(kelurahan)
      })
    });
    await loadSigners();
  } catch (err) {
    alert(`Gagal mereset penanda tangan BA: ${err.message}`);
  }
}

let seedingSignersLock = false;
async function renderSignersList() {
  const container = document.getElementById("signers-list");
  const titleEl = document.getElementById("signers-list-title");
  const countEl = document.getElementById("signers-selected-count");
  if (!container) return;

  const kelurahan = getSelectedSignerKelurahan();
  const customList = signersData.filter(s => s.kelurahan === kelurahan);

  if (customList.length === 0 && !seedingSignersLock) {
    seedingSignersLock = true;
    try {
      await ensureDefaultSignersSeeded(kelurahan);
      await loadSigners();
    } finally {
      seedingSignersLock = false;
    }
    return;
  }

  if (titleEl) {
    titleEl.textContent = `Penanda Tangan BA — Kel. ${kelurahan}`;
  }

  const selectedCount = customList.filter(s => s.selected !== false).length;
  if (countEl) {
    countEl.textContent = `${selectedCount} dari ${customList.length} penanda tangan dipilih untuk dicetak di BA`;
  }

  container.innerHTML = customList.map((s, idx) => {
    const isChecked = s.selected !== false;
    return `
      <div class="signer-item ${isChecked ? "selected-ba" : ""}">
        <label class="signer-left">
          <input type="checkbox" class="signer-checkbox" ${isChecked ? "checked" : ""} onchange="toggleSignerSelection(${s.id}, this.checked)" />
          <div>
            <strong>${idx + 1}. ${s.nama}</strong>
            <span>${s.jabatan}${s.nip ? ` • ${s.nip}` : ""}</span>
          </div>
        </label>
        <button type="button" class="btn-delete" onclick="deleteSigner(${s.id})">Hapus</button>
      </div>
    `;
  }).join("");
}

function getScopedData() {
  if (!currentUser) return [];
  const byYear = allData.filter(d => String(d.tahun || "2027") === String(viewYear));
  if (currentUser.role === "kecamatan") return byYear;
  return byYear.filter(d => d.kelurahan === currentUser.kelurahan);
}

// GPS & LEAFLET MAP PICKER
function ambilKoordinat() {
  const statusEl = document.getElementById("gps-status");
  const inputEl = document.getElementById("inp-koordinat");
  const btnEl = document.getElementById("btn-get-gps");

  if (!navigator.geolocation) {
    statusEl.textContent = "Browser tidak mendukung fitur GPS.";
    return;
  }

  btnEl.disabled = true;
  btnEl.textContent = "⏳ Mencari...";
  statusEl.textContent = "Mengambil lokasi satelit GPS...";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude.toFixed(6);
      const lng = pos.coords.longitude.toFixed(6);
      const acc = Math.round(pos.coords.accuracy);
      inputEl.value = `${lat}, ${lng}`;
      statusEl.innerHTML = `✅ Koordinat terkunci (Akurasi ±${acc}m)`;
      btnEl.disabled = false;
      btnEl.textContent = "📍 Perbarui";
    },
    () => {
      statusEl.textContent = "⚠️ Gagal mengambil lokasi GPS. Anda dapat memilih manual lewat tombol Pilih di Peta.";
      btnEl.disabled = false;
      btnEl.textContent = "📍 Ambil GPS";
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

function openMapPicker() {
  const currentVal = document.getElementById("inp-koordinat").value.trim();
  let lat = -7.265757;
  let lng = 112.785123;

  if (currentVal && currentVal.includes(",")) {
    const parts = currentVal.split(",").map(x => parseFloat(x.trim()));
    if (!isNaN(parts[0]) && !isNaN(parts[1])) {
      lat = parts[0];
      lng = parts[1];
    }
  }

  tempPickedCoords = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  document.getElementById("picked-coord-display").value = tempPickedCoords;
  document.getElementById("modal-map-picker").classList.add("open");

  setTimeout(() => {
    if (!pickerMap && typeof L !== "undefined") {
      pickerMap = L.map("map-picker-container").setView([lat, lng], 15);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap"
      }).addTo(pickerMap);

      pickerMarker = L.marker([lat, lng], { draggable: true }).addTo(pickerMap);

      pickerMarker.on("dragend", function () {
        const pos = pickerMarker.getLatLng();
        tempPickedCoords = `${pos.lat.toFixed(6)}, ${pos.lng.toFixed(6)}`;
        document.getElementById("picked-coord-display").value = tempPickedCoords;
      });

      pickerMap.on("click", function (e) {
        const { lat: cLat, lng: cLng } = e.latlng;
        pickerMarker.setLatLng([cLat, cLng]);
        tempPickedCoords = `${cLat.toFixed(6)}, ${cLng.toFixed(6)}`;
        document.getElementById("picked-coord-display").value = tempPickedCoords;
      });
    } else if (pickerMap) {
      pickerMap.invalidateSize();
      pickerMap.setView([lat, lng], 15);
      pickerMarker.setLatLng([lat, lng]);
    }
  }, 150);
}

function closeMapPicker() {
  document.getElementById("modal-map-picker").classList.remove("open");
}

function confirmPickedCoordinate() {
  document.getElementById("inp-koordinat").value = tempPickedCoords;
  document.getElementById("gps-status").innerHTML = `📌 Koordinat dipilih manual: <b>${tempPickedCoords}</b>`;
  closeMapPicker();
}

// KOMPRESI FOTO OTOMATIS
function handlePhotoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const originalKB = Math.round(file.size / 1024);
  const reader = new FileReader();

  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const MAX_WIDTH = 900;
      let width = img.width;
      let height = img.height;

      if (width > MAX_WIDTH) {
        height = Math.round((height * MAX_WIDTH) / width);
        width = MAX_WIDTH;
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      compressedPhotoBase64 = canvas.toDataURL("image/jpeg", 0.7);
      const compressedKB = Math.round((compressedPhotoBase64.length * 3) / 4 / 1024);

      document.getElementById("photo-preview-img").src = compressedPhotoBase64;
      document.getElementById("photo-preview-wrap").style.display = "block";
      document.getElementById("photo-size-info").textContent = `✅ Terkompresi: ${originalKB} KB → ${compressedKB} KB`;
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function removePhoto() {
  compressedPhotoBase64 = "";
  document.getElementById("inp-foto").value = "";
  document.getElementById("photo-preview-wrap").style.display = "none";
}

function openLightbox(src) {
  document.getElementById("lightbox-img").src = src;
  document.getElementById("lightbox").classList.add("open");
}

function setSelectedBidang(val) {
  document.querySelectorAll(".bidang-opt").forEach(b => {
    b.classList.toggle("selected", b.dataset.val === val);
  });
  document.getElementById("inp-bidang").value = val;
}

function configureModalPermissions() {
  const tahunSelect = document.getElementById("inp-tahun");
  const kelSelect = document.getElementById("inp-kelurahan");
  const statusSelect = document.getElementById("inp-status");
  const kecVerifBox = document.getElementById("kecamatan-verif-fields");

  statusSelect.innerHTML = STATUS_LIST.map(st => `<option value="${st}">${st}</option>`).join("");

  tahunSelect.value = activeInputYear;
  tahunSelect.disabled = true;

  if (currentUser.role === "kelurahan") {
    kelSelect.value = currentUser.kelurahan;
    kelSelect.disabled = true;
    kecVerifBox.style.display = "none";
  } else {
    kelSelect.disabled = false;
    kecVerifBox.style.display = "block";
  }
}

function openModal() {
  if (!isInputAllowedForYear(viewYear)) {
    alert(`Penginputan usulan dikunci untuk TA ${viewYear}. Tahun Anggaran aktif saat ini adalah TA ${activeInputYear}.`);
    return;
  }

  document.getElementById("edit-id").value = "";
  document.getElementById("usulan-form").reset();
  removePhoto();
  setSelectedBidang("Saluran & Drainase");
  configureModalPermissions();
  document.getElementById("inp-tahun").value = activeInputYear;
  document.getElementById("inp-status").value = "Menjadi Bahan Pertimbangan";
  updateScorePreview();
  document.getElementById("modal-form-title").textContent = `Form Usulan Warga (TA ${activeInputYear})`;
  document.getElementById("btn-submit-form").textContent = "Simpan Usulan RW";
  document.getElementById("gps-status").textContent = "Ketuk Ambil GPS untuk lokasi saat ini atau Pilih di Peta untuk menentukan titik manual.";
  document.getElementById("modal-form").classList.add("open");
}

function editUsulan(id) {
  const item = allData.find(d => d.id === id);
  if (!item) return;

  if (!isInputAllowedForYear(item.tahun || viewYear)) {
    alert(`Data pada TA ${item.tahun} bersifat arsip (hanya lihat) karena Tahun Anggaran aktif adalah TA ${activeInputYear}.`);
    return;
  }

  document.getElementById("edit-id").value = item.id;
  configureModalPermissions();

  document.getElementById("inp-tahun").value = String(item.tahun || activeInputYear);
  document.getElementById("inp-kelurahan").value = item.kelurahan;
  document.getElementById("inp-rw").value = item.rw;
  document.getElementById("inp-rt").value = item.rt || "";
  setSelectedBidang(item.bidang);
  document.getElementById("inp-judul").value = item.judul;
  document.getElementById("inp-lokasi").value = item.lokasi;
  document.getElementById("inp-urgensi").value = String(item.urgensi || 65);
  document.getElementById("inp-dampak").value = String(item.dampak || 70);
  document.getElementById("inp-kesiapan").value = String(item.kesiapan || 100);
  document.getElementById("inp-status").value = normalizeStatus(item.status);
  document.getElementById("inp-koordinat").value = item.koordinat || "";
  document.getElementById("inp-anggaran").value = (item.anggaran || 0).toLocaleString("id-ID");
  document.getElementById("inp-pengusul").value = item.pengusul;

  if (currentUser.role === "kecamatan") {
    document.getElementById("inp-perhatian").value = item.perhatianKecamatan ? "true" : "false";
    document.getElementById("inp-catatan-kec").value = item.catatanKecamatan || "";
  }

  if (item.foto) {
    compressedPhotoBase64 = item.foto;
    document.getElementById("photo-preview-img").src = item.foto;
    document.getElementById("photo-preview-wrap").style.display = "block";
    document.getElementById("photo-size-info").textContent = "Foto tersimpan (klik Hapus Foto jika ingin mengganti)";
  } else {
    removePhoto();
  }

  updateScorePreview();
  document.getElementById("modal-form-title").textContent = "Edit Usulan Warga";
  document.getElementById("btn-submit-form").textContent = "Simpan Perubahan";
  document.getElementById("modal-form").classList.add("open");
}

function closeModal() {
  document.getElementById("modal-form").classList.remove("open");
}

// SIMPAN / EDIT USULAN LANGSUNG KE API/USULAN.PHP
async function saveUsulan(e) {
  e.preventDefault();
  if (!isInputAllowedForYear(viewYear)) {
    alert(`Penginputan hanya diperbolehkan pada Tahun Anggaran Aktif (TA ${activeInputYear}).`);
    return;
  }

  const submitBtn = document.getElementById("btn-submit-form");
  const prevBtnText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = "⏳ Menyimpan ke Server...";

  try {
    const editIdVal = document.getElementById("edit-id").value;
    const isEdit = editIdVal !== "";
    const existingItem = isEdit ? allData.find(d => d.id === Number(editIdVal)) : null;

    const rawAnggaran = document.getElementById("inp-anggaran").value.replace(/\D/g, "");
    const urgensi = Number(document.getElementById("inp-urgensi").value);
    const dampak = Number(document.getElementById("inp-dampak").value);
    const kesiapan = Number(document.getElementById("inp-kesiapan").value);
    const skor = hitungSkorUrgensi(urgensi, dampak, kesiapan);

    const kelurahanVal = currentUser.role === "kelurahan"
      ? currentUser.kelurahan
      : document.getElementById("inp-kelurahan").value;

    const tahunVal = String(activeInputYear);

    const perhatianKecamatan = currentUser.role === "kecamatan"
      ? document.getElementById("inp-perhatian").value === "true"
      : (existingItem ? existingItem.perhatianKecamatan : false);

    const catatanKecamatan = currentUser.role === "kecamatan"
      ? document.getElementById("inp-catatan-kec").value.trim()
      : (existingItem ? existingItem.catatanKecamatan : "");

    const item = {
      tahun: tahunVal,
      kelurahan: kelurahanVal,
      rw: document.getElementById("inp-rw").value.trim(),
      rt: document.getElementById("inp-rt").value.trim(),
      bidang: document.getElementById("inp-bidang").value,
      judul: document.getElementById("inp-judul").value.trim(),
      lokasi: document.getElementById("inp-lokasi").value.trim(),
      urgensi,
      dampak,
      kesiapan,
      skor,
      status: normalizeStatus(document.getElementById("inp-status").value),
      perhatianKecamatan,
      catatanKecamatan,
      koordinat: document.getElementById("inp-koordinat").value.trim(),
      foto: compressedPhotoBase64,
      anggaran: parseInt(rawAnggaran || "0", 10),
      pengusul: document.getElementById("inp-pengusul").value.trim(),
      tanggal: existingItem
        ? existingItem.tanggal
        : new Date().toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })
    };

    if (isEdit) {
      item.id = Number(editIdVal);
    }

    await apiRequest("usulan.php", {
      method: isEdit ? "PUT" : "POST",
      body: JSON.stringify(item)
    });

    document.getElementById("usulan-form").reset();
    removePhoto();
    updateScorePreview();
    closeModal();
    await loadData();
  } catch (err) {
    alert(`Gagal menyimpan usulan ke server: ${err.message}`);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = prevBtnText;
  }
}

async function updateStatusUsulan(id, newStatus) {
  if (!isInputAllowedForYear(viewYear)) return;
  const record = allData.find(d => d.id === id);
  if (!record) return;

  try {
    await apiRequest("usulan.php", {
      method: "PUT",
      body: JSON.stringify({
        ...record,
        status: normalizeStatus(newStatus)
      })
    });
    await loadData();
  } catch (err) {
    alert(`Gagal mengubah status verifikasi: ${err.message}`);
    await loadData();
  }
}

async function togglePerhatianKecamatan(id) {
  if (currentUser.role !== "kecamatan" || !isInputAllowedForYear(viewYear)) return;
  const record = allData.find(d => d.id === id);
  if (!record) return;

  try {
    await apiRequest("usulan.php", {
      method: "PUT",
      body: JSON.stringify({
        ...record,
        perhatianKecamatan: !record.perhatianKecamatan
      })
    });
    await loadData();
  } catch (err) {
    alert(`Gagal mengubah tanda perhatian kecamatan: ${err.message}`);
  }
}

// CEKLIST HAPUS & KONFIRMASI PENGHAPUSAN LANGSUNG KE API/USULAN.PHP
function toggleUsulanCheck(id, isChecked) {
  if (!currentUser || !isInputAllowedForYear(viewYear)) return;
  if (isChecked) {
    selectedUsulanIds.add(id);
  } else {
    selectedUsulanIds.delete(id);
  }
  renderAll();
}

function toggleSelectAllVisible(isChecked) {
  if (!currentUser || !isInputAllowedForYear(viewYear)) return;
  currentPaginatedIds.forEach(id => {
    if (isChecked) {
      selectedUsulanIds.add(id);
    } else {
      selectedUsulanIds.delete(id);
    }
  });
  renderAll();
}

function clearSelectedUsulan() {
  selectedUsulanIds.clear();
  renderAll();
}

function updateChecklistToolbarUI() {
  const bar = document.getElementById("checklist-action-bar");
  if (!bar) return;

  const showChecklist = currentUser && isInputAllowedForYear(viewYear) && currentPaginatedIds.length > 0;
  if (!showChecklist) {
    bar.style.display = "none";
    return;
  }

  bar.style.display = "flex";
  const selectedCount = selectedUsulanIds.size;
  document.getElementById("selected-usulan-count").textContent = selectedCount;

  const delBtn = document.getElementById("btn-delete-selected");
  const clearBtn = document.getElementById("btn-clear-selection");
  delBtn.disabled = selectedCount === 0;
  delBtn.textContent = `🗑️ Hapus Terpilih (${selectedCount})`;
  clearBtn.style.display = selectedCount > 0 ? "inline-block" : "none";

  const selectAllCb = document.getElementById("select-all-page-checkbox");
  const allVisibleSelected = currentPaginatedIds.length > 0 && currentPaginatedIds.every(id => selectedUsulanIds.has(id));
  selectAllCb.checked = allVisibleSelected;
}

function openConfirmDeleteModal(idsArray, titleText, messageText) {
  if (!isInputAllowedForYear(viewYear)) return;
  pendingDeleteIds = [...idsArray];
  document.getElementById("confirm-delete-title").textContent = titleText;
  document.getElementById("confirm-delete-message").innerHTML = messageText;
  document.getElementById("btn-confirm-delete-yes").textContent =
    pendingDeleteIds.length > 1 ? `Ya, Hapus (${pendingDeleteIds.length})` : "Ya, Hapus";
  document.getElementById("modal-confirm-delete").classList.add("open");
}

function closeConfirmDeleteModal() {
  pendingDeleteIds = [];
  document.getElementById("modal-confirm-delete").classList.remove("open");
}

async function executeConfirmedDelete() {
  if (!pendingDeleteIds.length || !isInputAllowedForYear(viewYear)) {
    closeConfirmDeleteModal();
    return;
  }

  const idsToDelete = [...pendingDeleteIds];
  const yesBtn = document.getElementById("btn-confirm-delete-yes");
  yesBtn.disabled = true;
  yesBtn.textContent = "⏳ Menghapus...";

  try {
    await apiRequest("usulan.php", {
      method: "DELETE",
      body: JSON.stringify({ ids: idsToDelete })
    });
    idsToDelete.forEach(id => selectedUsulanIds.delete(id));
    closeConfirmDeleteModal();
    await loadData();
  } catch (err) {
    alert(`Gagal menghapus data di server: ${err.message}`);
    closeConfirmDeleteModal();
  } finally {
    yesBtn.disabled = false;
  }
}

function deleteUsulan(id) {
  if (!isInputAllowedForYear(viewYear)) return;
  const item = allData.find(d => d.id === id);
  const judulUsulan = item ? `"<b>${item.judul}</b>" (${item.kelurahan} • ${item.rw})` : "ini";
  openConfirmDeleteModal(
    [id],
    "⚠️ Perhatian! Hapus Usulan",
    `Anda akan menghapus usulan ${judulUsulan}.<br/><br/>Tindakan ini permanen dan data tidak dapat dikembalikan. Lanjutkan menghapus?`
  );
}

function promptDeleteSelectedUsulan() {
  if (!currentUser || !isInputAllowedForYear(viewYear)) return;
  const ids = Array.from(selectedUsulanIds);
  if (ids.length === 0) return;

  openConfirmDeleteModal(
    ids,
    "⚠️ Perhatian! Hapus Usulan Terpilih",
    `Anda telah mencentang sebanyak <b>${ids.length} usulan</b> untuk dihapus.<br/><br/>Semua data usulan yang dicentang akan dihapus secara permanen dari database. Lanjutkan?`
  );
}

function formatRibuan(input) {
  let val = input.value.replace(/\D/g, "");
  input.value = val ? parseInt(val, 10).toLocaleString("id-ID") : "";
}

function formatRupiah(num) {
  return "Rp " + (num || 0).toLocaleString("id-ID");
}

document.querySelectorAll(".bidang-opt").forEach(btn => {
  btn.addEventListener("click", () => {
    setSelectedBidang(btn.dataset.val);
  });
});

document.getElementById("modal-form").addEventListener("click", function (e) {
  if (e.target === this) {
    closeModal();
  }
});

document.getElementById("modal-map-picker").addEventListener("click", function (e) {
  if (e.target === this) {
    closeMapPicker();
  }
});

function switchTab(tab) {
  document.querySelectorAll(".view-section").forEach(s => s.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
  document.getElementById("view-" + tab).classList.add("active");
  document.getElementById("nav-" + tab).classList.add("active");
  if (tab === "setting") {
    renderSignersList();
  }
}

function getStatusClass(status) {
  return normalizeStatus(status) === "Menjadi Prioritas" ? "status-prioritas" : "status-pertimbangan";
}

function onFilterOrSearchChange() {
  currentPage = 1;
  renderAll();
}

function goToPage(page) {
  currentPage = page;
  renderAll();
}

function changePageSize(newSize) {
  pageSize = Number(newSize) || 5;
  currentPage = 1;
  renderAll();
}

function renderAll() {
  const scopedData = getScopedData();
  const totalUsulan = scopedData.length;
  const totalAnggaran = scopedData.reduce((sum, item) => sum + item.anggaran, 0);
  const pertimbanganCount = scopedData.filter(d => normalizeStatus(d.status) === "Menjadi Bahan Pertimbangan").length;
  const prioritasCount = scopedData.filter(d => normalizeStatus(d.status) === "Menjadi Prioritas").length;
  const perhatianKec = scopedData.filter(d => d.perhatianKecamatan).length;

  document.getElementById("stat-total-usulan").textContent = `${totalUsulan} Usulan`;
  document.getElementById("stat-total-anggaran").textContent = `Estimasi Pagu: ${formatRupiah(totalAnggaran)}`;
  document.getElementById("stat-pertimbangan").textContent = `${pertimbanganCount} Usulan`;
  document.getElementById("stat-prioritas").textContent = `${prioritasCount} Usulan`;
  document.getElementById("stat-perhatian-kec").textContent = `${perhatianKec} Usulan`;

  if (currentUser.role === "kecamatan") {
    const yearAllData = allData.filter(d => String(d.tahun || "2027") === String(viewYear));
    const kelContainer = document.getElementById("kelurahan-bars");
    kelContainer.innerHTML = KELURAHAN_LIST.map(kel => {
      const count = yearAllData.filter(d => d.kelurahan === kel).length;
      const pct = totalUsulan > 0 ? Math.round((count / totalUsulan) * 100) : 0;
      return `
        <div class="kelurahan-item">
          <div class="kel-row">
            <span class="kel-name">${kel}</span>
            <span class="kel-count">${count} usulan (${pct}%)</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    }).join("");
  }

  const chipsContainer = document.getElementById("filter-chips");
  if (currentUser.role === "kecamatan") {
    chipsContainer.style.display = "flex";
    chipsContainer.innerHTML = ["Semua", ...KELURAHAN_LIST].map(f => `
      <button class="chip ${activeKelFilter === f ? "active" : ""}" onclick="setKelFilter('${f}')">${f}</button>
    `).join("");
  } else {
    chipsContainer.style.display = "none";
  }

  const statusFilterOptions = ["Semua", ...STATUS_LIST, "Perhatian Kecamatan"];
  const statusChipsContainer = document.getElementById("status-filter-chips");
  statusChipsContainer.innerHTML = statusFilterOptions.map(s => `
    <button class="chip ${activeStatusFilter === s ? "active" : ""}" onclick="setStatusFilter('${s}')">${s}</button>
  `).join("");

  const recentContainer = document.getElementById("recent-list");
  if (scopedData.length === 0) {
    recentContainer.innerHTML = isInputAllowedForYear(viewYear)
      ? `<div class="empty-state">Belum ada usulan RW masuk untuk TA ${viewYear}. Klik tombol <b>+ Input Usulan</b> untuk mulai mendata.</div>`
      : `<div class="empty-state">Tidak ada arsip usulan RW untuk TA ${viewYear}.</div>`;
  } else {
    recentContainer.innerHTML = scopedData.slice(0, 3).map(d => renderCardHTML(d, false)).join("");
  }

  const keyword = (document.getElementById("search-input")?.value || "").toLowerCase();
  const filtered = scopedData
    .filter(item => {
      const matchKel = currentUser.role === "kecamatan"
        ? (activeKelFilter === "Semua" || item.kelurahan === activeKelFilter)
        : (item.kelurahan === currentUser.kelurahan);

      const normSt = normalizeStatus(item.status);
      const matchStatus = activeStatusFilter === "Semua"
        ? true
        : (activeStatusFilter === "Perhatian Kecamatan" ? item.perhatianKecamatan : normSt === activeStatusFilter);

      const matchKey = item.judul.toLowerCase().includes(keyword) ||
                       item.lokasi.toLowerCase().includes(keyword) ||
                       item.rw.toLowerCase().includes(keyword) ||
                       item.kelurahan.toLowerCase().includes(keyword);
      return matchKel && matchStatus && matchKey;
    })
    .sort((a, b) => (b.skor - a.skor) || (Number(b.perhatianKecamatan) - Number(a.perhatianKecamatan)) || (b.id - a.id));

  const countTextEl = document.getElementById("usulan-count-text");
  const countBadgeEl = document.getElementById("usulan-count-badge");
  if (countTextEl && countBadgeEl) {
    const hasFilter = keyword.trim() !== "" || activeStatusFilter !== "Semua" || (currentUser.role === "kecamatan" && activeKelFilter !== "Semua");
    countTextEl.innerHTML = hasFilter
      ? `Jumlah usulan masuk: <strong>${filtered.length}</strong> <span style="color:var(--text-muted);font-size:11px;">(dari ${totalUsulan} usulan masuk TA ${viewYear})</span>`
      : `Jumlah usulan masuk: <strong>${filtered.length} Usulan</strong>`;
    countBadgeEl.textContent = currentUser.role === "kecamatan"
      ? (activeKelFilter === "Semua" ? `Se-Kecamatan • TA ${viewYear}` : `${activeKelFilter} • TA ${viewYear}`)
      : `Kel. ${currentUser.kelurahan} • TA ${viewYear}`;
  }

  if (currentUser.role === "kecamatan") {
    const highCount = filtered.filter(d => d.skor >= 80).length;
    const midCount = filtered.filter(d => d.skor >= 60 && d.skor < 80).length;
    const avgScore = filtered.length > 0
      ? Math.round(filtered.reduce((acc, d) => acc + d.skor, 0) / filtered.length)
      : 0;
    const topItem = filtered[0];

    document.getElementById("analisa-count-high").textContent = `${highCount}`;
    document.getElementById("analisa-count-mid").textContent = `${midCount}`;
    document.getElementById("analisa-avg-score").textContent = `${avgScore}`;

    document.getElementById("analisa-summary-text").innerHTML = filtered.length > 0
      ? `TA ${viewYear} • Diurutkan otomatis dari skor paling urgen ke terendah (${filtered.length} data tampil). Tertinggi: <b>${topItem.judul}</b> (${topItem.kelurahan}, skor <b>${topItem.skor}</b>).`
      : `Belum ada data usulan pada TA ${viewYear} / filter aktif untuk dianalisa.`;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  if (currentPage > totalPages) currentPage = totalPages;
  const startIdx = (currentPage - 1) * pageSize;
  const paginatedItems = filtered.slice(startIdx, startIdx + pageSize);

  currentPaginatedIds = paginatedItems.map(item => item.id);
  updateChecklistToolbarUI();

  const fullContainer = document.getElementById("full-list");
  fullContainer.innerHTML = paginatedItems.length
    ? paginatedItems.map(d => renderCardHTML(d, true)).join("")
    : `<div class="empty-state">Tidak ada usulan yang sesuai pada TA ${viewYear} / filter aktif.</div>`;

  renderPaginationBar(filtered.length, totalPages, startIdx);

  const kpiGridEl = document.getElementById("rekap-kpi-grid");
  if (kpiGridEl) {
    kpiGridEl.innerHTML = `
      <div class="rekap-kpi-box">
        <span class="kpi-label">Total Usulan Masuk</span>
        <div class="kpi-val">${totalUsulan} Usulan</div>
        <div class="kpi-sub">Tahun Anggaran ${viewYear}</div>
      </div>
      <div class="rekap-kpi-box">
        <span class="kpi-label">Total Estimasi Pagu</span>
        <div class="kpi-val" style="font-size:15px;color:var(--primary);">${formatRupiah(totalAnggaran)}</div>
        <div class="kpi-sub">Akumulasi usulan tercatat</div>
      </div>
    `;
  }

  const statusSummaryEl = document.getElementById("status-summary");
  const statusItems = [
    {
      label: "Menjadi Prioritas",
      count: prioritasCount,
      pagu: scopedData.filter(d => normalizeStatus(d.status) === "Menjadi Prioritas").reduce((s, d) => s + d.anggaran, 0),
      barClass: ""
    },
    {
      label: "Menjadi Bahan Pertimbangan",
      count: pertimbanganCount,
      pagu: scopedData.filter(d => normalizeStatus(d.status) === "Menjadi Bahan Pertimbangan").reduce((s, d) => s + d.anggaran, 0),
      barClass: "info"
    },
    {
      label: "⭐ Menjadi Perhatian Kecamatan",
      count: perhatianKec,
      pagu: scopedData.filter(d => d.perhatianKecamatan).reduce((s, d) => s + d.anggaran, 0),
      barClass: "warn"
    }
  ];

  statusSummaryEl.innerHTML = statusItems.map(st => {
    const pct = totalUsulan > 0 ? Math.round((st.count / totalUsulan) * 100) : 0;
    return `
      <div class="rekap-status-card">
        <div class="rekap-status-top">
          <span class="rekap-status-name">${st.label}</span>
          <span class="prop-badge">${st.count} Usulan (${pct}%)</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${st.barClass}" style="width: ${pct}%"></div>
        </div>
        <div class="rekap-status-meta">
          <span>Pagu: <b>${formatRupiah(st.pagu)}</b></span>
          <span>${pct}% dari total</span>
        </div>
      </div>
    `;
  }).join("");

  const bidangStats = {};
  scopedData.forEach(d => {
    if (!bidangStats[d.bidang]) {
      bidangStats[d.bidang] = { count: 0, pagu: 0 };
    }
    bidangStats[d.bidang].count += 1;
    bidangStats[d.bidang].pagu += Number(d.anggaran || 0);
  });

  const bidangContainer = document.getElementById("bidang-summary");
  const bidangEntries = Object.entries(bidangStats).sort((a, b) => b[1].count - a[1].count);

  bidangContainer.innerHTML = bidangEntries.length
    ? bidangEntries.map(([bidang, info]) => {
        const pct = totalUsulan > 0 ? Math.round((info.count / totalUsulan) * 100) : 0;
        return `
          <div class="rekap-bidang-item">
            <div class="rekap-bidang-head">
              <span class="rekap-bidang-name">${bidang}</span>
              <span class="prop-badge">${info.count} Usulan (${pct}%)</span>
            </div>
            <div class="progress-track" style="margin-bottom:6px;">
              <div class="progress-fill" style="width: ${pct}%"></div>
            </div>
            <div class="rekap-bidang-pagu">Estimasi Pagu: ${formatRupiah(info.pagu)}</div>
          </div>
        `;
      }).join("")
    : `<div class="empty-state">Belum ada data rekapitulasi untuk TA ${viewYear}.</div>`;
}

function renderPaginationBar(totalFiltered, totalPages, startIdx) {
  const bar = document.getElementById("pagination-bar");
  if (totalFiltered === 0) {
    bar.style.display = "none";
    return;
  }

  bar.style.display = "flex";
  const showStart = startIdx + 1;
  const showEnd = Math.min(totalFiltered, startIdx + pageSize);

  let pageButtonsHTML = "";
  for (let p = 1; p <= totalPages; p++) {
    if (totalPages > 7 && p > 2 && p < totalPages - 1 && Math.abs(p - currentPage) > 1) {
      if (p === 3 || p === totalPages - 2) {
        pageButtonsHTML += `<span style="font-size:11px;color:var(--text-muted);">…</span>`;
      }
      continue;
    }
    pageButtonsHTML += `<button type="button" class="page-btn ${p === currentPage ? "active" : ""}" onclick="goToPage(${p})">${p}</button>`;
  }

  bar.innerHTML = `
    <div class="pagination-info">
      Menampilkan ${showStart}–${showEnd} dari ${totalFiltered} data
    </div>
    <div class="pagination-controls">
      <select onchange="changePageSize(this.value)" style="width:auto;padding:4px 7px;font-size:11px;border-radius:8px;">
        <option value="5" ${pageSize === 5 ? "selected" : ""}>5 / hal</option>
        <option value="10" ${pageSize === 10 ? "selected" : ""}>10 / hal</option>
        <option value="20" ${pageSize === 20 ? "selected" : ""}>20 / hal</option>
      </select>
      <button type="button" class="page-btn" ${currentPage <= 1 ? "disabled" : ""} onclick="goToPage(${currentPage - 1})">‹</button>
      ${pageButtonsHTML}
      <button type="button" class="page-btn" ${currentPage >= totalPages ? "disabled" : ""} onclick="goToPage(${currentPage + 1})">›</button>
    </div>
  `;
}

function renderCardHTML(item, allowChecklist = false) {
  const wilayah = item.rt ? `${item.kelurahan} • ${item.rw} / ${item.rt}` : `${item.kelurahan} • ${item.rw}`;
  const skorClass = item.skor >= 80 ? "score-pill high" : "score-pill";
  const isKecamatan = currentUser.role === "kecamatan";
  const normStatus = normalizeStatus(item.status);
  const isEditable = isInputAllowedForYear(item.tahun || viewYear);
  const showCheckbox = allowChecklist && isEditable;
  const isChecked = showCheckbox && selectedUsulanIds.has(item.id);

  const checkboxHTML = showCheckbox
    ? `<input type="checkbox" class="usulan-checkbox" title="Centang untuk menghapus usulan" ${isChecked ? "checked" : ""} onchange="toggleUsulanCheck(${item.id}, this.checked)" />`
    : "";

  const perhatianBannerHTML = item.perhatianKecamatan
    ? `<div class="perhatian-banner">
         <span>⭐ PERHATIAN KECAMATAN</span>
         <span>Prioritas Atensi</span>
       </div>`
    : "";

  const catatanKecHTML = item.catatanKecamatan
    ? `<div class="prop-catatan-kec"><strong>Catatan Kecamatan:</strong> ${item.catatanKecamatan}</div>`
    : "";

  const gpsHTML = item.koordinat
    ? `<a class="gps-link" href="https://www.google.com/maps?q=${encodeURIComponent(item.koordinat)}" target="_blank" rel="noopener">🗺️ ${item.koordinat}</a>`
    : "";

  const fotoIconHTML = item.foto
    ? `<button type="button" class="btn-photo-icon" onclick="openLightbox('${item.foto}')">🖼️ Lihat Foto</button>`
    : "";

  const statusSelectHTML = isEditable
    ? `<select class="status-select-inline ${getStatusClass(normStatus)}" onchange="updateStatusUsulan(${item.id}, this.value)">
         ${STATUS_LIST.map(st => `<option value="${st}" ${normStatus === st ? "selected" : ""}>${st}</option>`).join("")}
       </select>`
    : `<span class="status-select-inline ${getStatusClass(normStatus)}" style="cursor:default;">${normStatus}</span>`;

  const perhatianBtnHTML = (isKecamatan && isEditable)
    ? `<button type="button" class="btn-perhatian-toggle ${item.perhatianKecamatan ? "active" : ""}" onclick="togglePerhatianKecamatan(${item.id})">
         ${item.perhatianKecamatan ? "★ Perhatian" : "☆ Tandai Perhatian"}
       </button>`
    : "";

  const actionButtonsHTML = isEditable
    ? `<div class="prop-actions">
         <button class="btn-edit" onclick="editUsulan(${item.id})">✏️ Edit</button>
         <button class="btn-delete" onclick="deleteUsulan(${item.id})">🗑️ Hapus</button>
       </div>`
    : `<span class="readonly-pill">🔒 Arsip (Lihat Saja)</span>`;

  return `
    <div class="proposal-card ${item.perhatianKecamatan ? "is-perhatian" : ""} ${isChecked ? "is-checked" : ""}">
      ${perhatianBannerHTML}
      <div class="prop-top">
        <div class="prop-top-left">
          ${checkboxHTML}
          <span class="prop-badge">${wilayah} • TA ${item.tahun || viewYear}</span>
        </div>
        <span class="${skorClass}">Skor: ${item.skor}</span>
      </div>
      <div class="prop-title">${item.judul}</div>
      <div class="prop-loc">📍 ${item.lokasi} • Pengusul: ${item.pengusul}</div>
      ${catatanKecHTML}
      <div class="prop-meta-row">
        <span class="prop-bidang">${item.bidang}</span>
        ${statusSelectHTML}
        ${perhatianBtnHTML}
        ${gpsHTML}
        ${fotoIconHTML}
      </div>
      <div class="prop-footer">
        <span class="prop-budget">${formatRupiah(item.anggaran)}</span>
        ${actionButtonsHTML}
      </div>
    </div>
  `;
}

function setKelFilter(kel) {
  activeKelFilter = kel;
  currentPage = 1;
  renderAll();
}

function setStatusFilter(st) {
  activeStatusFilter = st;
  currentPage = 1;
  renderAll();
}

function getPrintDataset() {
  const baseData = [...getScopedData()].sort((a, b) => b.skor - a.skor);
  if (currentUser.role === "kelurahan") {
    return {
      data: baseData,
      scopeKey: currentUser.kelurahan,
      scopeTitle: `Kelurahan ${currentUser.kelurahan}, Kec. Mulyorejo`
    };
  }

  const selectedScope = document.getElementById("print-kelurahan-select")?.value || "Semua";
  if (selectedScope === "Semua") {
    return {
      data: baseData,
      scopeKey: "Semua",
      scopeTitle: "Kecamatan Mulyorejo (Semua Kelurahan)"
    };
  }

  return {
    data: baseData.filter(d => d.kelurahan === selectedScope),
    scopeKey: selectedScope,
    scopeTitle: `Kelurahan ${selectedScope}, Kec. Mulyorejo`
  };
}

function getSignersForPrintScope(scopeKey) {
  if (scopeKey && scopeKey !== "Semua") {
    return getSignersForKelurahan(scopeKey).filter(s => s.selected !== false);
  }
  const allKelSigners = [];
  KELURAHAN_LIST.forEach(kel => {
    getSignersForKelurahan(kel)
      .filter(s => s.selected !== false)
      .forEach(s => {
        allKelSigners.push({
          ...s,
          jabatan: `${s.jabatan} (${kel})`
        });
      });
  });
  return allKelSigners;
}

function printDaftarUsulan() {
  const { data: printData, scopeTitle } = getPrintDataset();

  const rowsHTML = printData.map((d, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td><strong>${d.kelurahan}</strong><br/>${d.rw}${d.rt ? " / " + d.rt : ""}</td>
      <td><strong>${d.judul}</strong><br/><span style="color:#475569;">${d.lokasi}</span></td>
      <td>${d.bidang}</td>
      <td><strong>${d.skor}</strong></td>
      <td>${normalizeStatus(d.status)}${d.perhatianKecamatan ? "<br/><b>[Perhatian Kec.]</b>" : ""}</td>
      <td>${formatRupiah(d.anggaran)}</td>
    </tr>
  `).join("");

  document.getElementById("print-area").innerHTML = `
    <div class="print-doc-header">
      <h2>Daftar Usulan Musrenbang TA ${viewYear}</h2>
      <div>${scopeTitle} • Kota Surabaya</div>
      <div style="font-size:10px;margin-top:3px;">Dicetak pada: ${new Date().toLocaleDateString("id-ID", { dateStyle: "full" })}</div>
    </div>
    <table class="print-table">
      <thead>
        <tr>
          <th style="width:32px;">No</th>
          <th>Wilayah</th>
          <th>Usulan & Lokasi</th>
          <th>Bidang</th>
          <th>Skor</th>
          <th>Status</th>
          <th>Estimasi Pagu</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHTML || `<tr><td colspan="7" style="text-align:center;">Tidak ada data usulan pada cakupan terpilih (TA ${viewYear}).</td></tr>`}
      </tbody>
    </table>
  `;
  window.print();
}

function printBeritaAcara() {
  const { data: printData, scopeKey, scopeTitle } = getPrintDataset();
  const totalAnggaran = printData.reduce((s, d) => s + d.anggaran, 0);
  const activeSigners = getSignersForPrintScope(scopeKey);

  if (activeSigners.length === 0) {
    alert("Belum ada penanda tangan BA yang dipilih/dicentang. Silakan centang minimal satu penanda tangan pada menu Setting.");
    return;
  }

  const rowsHTML = printData.map((d, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${d.kelurahan} (${d.rw})</td>
      <td>${d.judul} — <em>${d.lokasi}</em></td>
      <td>${d.skor}</td>
      <td>${normalizeStatus(d.status)}${d.perhatianKecamatan ? " (Perhatian Khusus)" : ""}</td>
      <td>${formatRupiah(d.anggaran)}</td>
    </tr>
  `).join("");

  const signersHTML = activeSigners.map(s => `
    <div class="sig-box">
      <div>${s.jabatan}</div>
      ${s.nip ? `<div style="font-size:10px;color:#475569;">${s.nip}</div>` : ""}
      <div class="sig-space"></div>
      <div class="sig-name">${s.nama}</div>
    </div>
  `).join("");

  document.getElementById("print-area").innerHTML = `
    <div class="print-doc-header">
      <h2>Berita Acara Hasil Usulan Musrenbang</h2>
      <div>Tahun Anggaran ${viewYear} • ${scopeTitle}</div>
    </div>
    <div class="ba-narasi">
      Pada hari ini, <strong>${new Date().toLocaleDateString("id-ID", { dateStyle: "full" })}</strong>, telah dilaksanakan rekapitulasi dan pembahasan hasil usulan masyarakat Tahun Anggaran <strong>${viewYear}</strong> untuk <strong>${scopeTitle}</strong> dengan total sebanyak <strong>${printData.length} usulan</strong> dan estimasi pagu sebesar <strong>${formatRupiah(totalAnggaran)}</strong>, dengan rincian sebagai berikut:
    </div>
    <table class="print-table">
      <thead>
        <tr>
          <th style="width:30px;">No</th>
          <th>Kelurahan / RW</th>
          <th>Uraian Usulan & Lokasi</th>
          <th>Skor</th>
          <th>Status Verifikasi</th>
          <th>Pagu (Rp)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHTML || `<tr><td colspan="6" style="text-align:center;">Belum ada usulan tercatat pada cakupan terpilih (TA ${viewYear}).</td></tr>`}
      </tbody>
    </table>
    <div class="ba-narasi">
      Demikian Berita Acara ini dibuat dan disahkan oleh para pihak terkait untuk dipergunakan sebagaimana mestinya.
    </div>
    <div class="ba-signatures">
      ${signersHTML}
    </div>
  `;
  window.print();
}

function exportCSV() {
  const { data: scopedData } = getPrintDataset();
  if (!scopedData.length) return alert(`Belum ada data usulan pada TA ${viewYear} untuk diekspor.`);
  const headers = [
    "No", "Tahun Anggaran", "Kelurahan", "RW", "RT", "Bidang", "Judul Usulan", "Lokasi",
    "Skor Urgensi", "Status Verifikasi", "Perhatian Kecamatan", "Catatan Kecamatan",
    "Koordinat GPS", "Link Google Maps", "Lampiran Foto", "Estimasi Anggaran", "Pengusul", "Tanggal"
  ];
  const rows = scopedData.map((d, idx) => [
    idx + 1,
    `"${d.tahun || viewYear}"`,
    `"${d.kelurahan}"`,
    `"${d.rw}"`,
    `"${d.rt || "-"}"`,
    `"${d.bidang}"`,
    `"${d.judul.replace(/"/g, '""')}"`,
    `"${d.lokasi.replace(/"/g, '""')}"`,
    d.skor,
    `"${normalizeStatus(d.status)}"`,
    `"${d.perhatianKecamatan ? "Ya (Perhatian Khusus)" : "Tidak"}"`,
    `"${(d.catatanKecamatan || "-").replace(/"/g, '""')}"`,
    `"${d.koordinat || "-"}"`,
    d.koordinat ? `"https://www.google.com/maps?q=${d.koordinat.replace(/\s+/g, "")}"` : `"-"`,
    d.foto ? `"Ada Foto"` : `"Tidak Ada"`,
    d.anggaran,
    `"${d.pengusul}"`,
    `"${d.tanggal}"`
  ]);
  const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const scopeName = currentUser.role === "kecamatan"
    ? (document.getElementById("print-kelurahan-select")?.value === "Semua" ? "Kec_Mulyorejo" : `Kel_${document.getElementById("print-kelurahan-select").value.replace(/\s+/g, "_")}`)
    : `Kel_${currentUser.kelurahan.replace(/\s+/g, "_")}`;
  a.href = url;
  a.download = `Rekap_Musrenbang_TA${viewYear}_${scopeName}_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

initDB();
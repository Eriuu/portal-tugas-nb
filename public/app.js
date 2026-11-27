// Mencegah XSS: semua teks dari server di-escape sebelum masuk ke innerHTML.
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '#');

function readSession() {
  try {
    const s = JSON.parse(localStorage.getItem('session'));
    return s && s.token && s.user ? s : null;
  } catch {
    return null;
  }
}

let session = readSession();
localStorage.removeItem('user'); // sisa format sesi lama

document.addEventListener('DOMContentLoaded', () => {
  if (session) initDashboard();
});

// Semua permintaan ke API (selain login) lewat sini agar token selalu dikirim.
async function api(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${session.token}` },
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (res.status === 401) {
    localStorage.removeItem('session');
    alert('Sesi berakhir, silakan login ulang.');
    location.reload();
    throw new Error('Sesi berakhir');
  }
  if (!res.ok) throw new Error((data && data.error) || 'Terjadi kesalahan.');
  return data;
}

// Login
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('username').value;
  const password = document.getElementById('password').value;
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || 'Login gagal.');
    session = { token: data.token, user: data.user };
    localStorage.setItem('session', JSON.stringify(session));
    initDashboard();
  } catch {
    alert('Tidak dapat terhubung ke server.');
  }
});

function initDashboard() {
  const user = session.user;
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('dashboardView').classList.remove('hidden');

  document.getElementById('userNameDisplay').textContent = user.nama;
  document.getElementById('userRoleDisplay').textContent = `Role: ${user.role.toUpperCase()}`;

  // Tampilan menyesuaikan role; keamanan sebenarnya dijaga di server.
  if (user.role === 'dosen') {
    document.getElementById('formMateriBox').classList.remove('hidden');
  } else {
    document.getElementById('formTugasBox').classList.remove('hidden');
  }

  loadData();
}

async function loadData() {
  try {
    const materi = await api('/api/materi');
    document.getElementById('countMateri').textContent = materi.length;
    document.getElementById('materiList').innerHTML = materi
      .map(
        (m) => `
    <div class="nb-card">
      <strong>${esc(m.judul)}</strong>
      <p style="margin:6px 0 12px; font-size:0.9rem;">${esc(m.deskripsi)}</p>
      <a href="${safeUrl(m.file_url)}" target="_blank" rel="noopener" class="btn btn-light" style="text-decoration:none; display:inline-block;">Unduh Materi</a>
    </div>
  `
      )
      .join('');

    const tugas = await api('/api/tugas');
    document.getElementById('countTugas').textContent = tugas.length;
    document.getElementById('tugasList').innerHTML = tugas
      .map(
        (t) => `
    <div class="nb-card">
      <strong>${esc(t.judul_tugas)}</strong>
      <p style="margin:4px 0 10px; font-family:'Space Mono',monospace; font-size:0.85rem;">Oleh: ${esc(t.nama_mahasiswa)}</p>
      <a href="${safeUrl(t.file_url)}" target="_blank" rel="noopener" class="btn btn-light" style="text-decoration:none; display:inline-block;">Lihat Berkas</a>
    </div>
  `
      )
      .join('');
  } catch (err) {
    if (err.message !== 'Sesi berakhir') alert(`Gagal memuat data: ${err.message}`);
  }
}

// Submit Materi (Dosen)
document.getElementById('materiForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData();
  fd.append('judul', document.getElementById('judulMateri').value);
  fd.append('deskripsi', document.getElementById('deskripsiMateri').value);
  fd.append('file', document.getElementById('fileMateri').files[0]);
  try {
    await api('/api/materi', { method: 'POST', body: fd });
    e.target.reset();
    loadData();
  } catch (err) {
    if (err.message !== 'Sesi berakhir') alert(`Gagal membagikan materi: ${err.message}`);
  }
});

// Submit Tugas (Mahasiswa). Nama pengirim ditentukan server dari sesi.
document.getElementById('tugasForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData();
  fd.append('judul_tugas', document.getElementById('judulTugas').value);
  fd.append('file', document.getElementById('fileTugas').files[0]);
  try {
    await api('/api/tugas', { method: 'POST', body: fd });
    e.target.reset();
    loadData();
  } catch (err) {
    if (err.message !== 'Sesi berakhir') alert(`Gagal mengirim tugas: ${err.message}`);
  }
});

function switchTab(tab, btn) {
  document.querySelectorAll('.nav-item').forEach((el) => el.classList.remove('active'));
  if (btn) btn.classList.add('active');
  document.getElementById('tabMateri').classList.toggle('hidden', tab !== 'materi');
  document.getElementById('tabTugas').classList.toggle('hidden', tab !== 'tugas');
}

function logout() {
  localStorage.removeItem('session');
  location.reload();
}

let currentUser = JSON.parse(localStorage.getItem('user')) || null;

document.addEventListener('DOMContentLoaded', () => {
  if (currentUser) initDashboard();
});

// Login
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('username').value;
  const password = document.getElementById('password').value;

  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });

  const data = await res.json();
  if (!res.ok) return alert(data.error);

  currentUser = data.user;
  localStorage.setItem('user', JSON.stringify(currentUser));
  initDashboard();
});

function initDashboard() {
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('dashboardView').classList.remove('hidden');

  document.getElementById('userNameDisplay').textContent = currentUser.nama;
  document.getElementById('userRoleDisplay').textContent = `Role: ${currentUser.role.toUpperCase()}`;

  // Tampilkan form sesuai role
  if (currentUser.role === 'dosen') {
    document.getElementById('formMateriBox').classList.remove('hidden');
  } else {
    document.getElementById('formTugasBox').classList.remove('hidden');
  }

  loadData();
}

async function loadData() {
  // Load Materi
  const resM = await fetch('/api/materi');
  const materi = await resM.json();
  document.getElementById('countMateri').textContent = materi.length;
  document.getElementById('materiList').innerHTML = materi.map(m => `
    <div class="nb-card">
      <strong>${m.judul}</strong>
      <p style="margin:6px 0 12px; font-size:0.9rem;">${m.deskripsi || ''}</p>
      <a href="${m.file_url}" target="_blank" class="btn btn-light" style="text-decoration:none; display:inline-block;">Unduh Materi</a>
    </div>
  `).join('');

  // Load Tugas
  const resT = await fetch('/api/tugas');
  const tugas = await resT.json();
  document.getElementById('countTugas').textContent = tugas.length;
  document.getElementById('tugasList').innerHTML = tugas.map(t => `
    <div class="nb-card">
      <strong>${t.judul_tugas}</strong>
      <p style="margin:4px 0 10px; font-family:'Space Mono',monospace; font-size:0.85rem;">Oleh: ${t.nama_mahasiswa}</p>
      <a href="${t.file_url}" target="_blank" class="btn btn-light" style="text-decoration:none; display:inline-block;">Lihat Berkas</a>
    </div>
  `).join('');
}

// Submit Materi (Dosen)
document.getElementById('materiForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData();
  fd.append('judul', document.getElementById('judulMateri').value);
  fd.append('deskripsi', document.getElementById('deskripsiMateri').value);
  fd.append('file', document.getElementById('fileMateri').files[0]);

  const res = await fetch('/api/materi', { method: 'POST', body: fd });
  if (res.ok) {
    e.target.reset();
    loadData();
  }
});

// Submit Tugas (Mahasiswa)
document.getElementById('tugasForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData();
  fd.append('nama_mahasiswa', currentUser.nama);
  fd.append('judul_tugas', document.getElementById('judulTugas').value);
  fd.append('file', document.getElementById('fileTugas').files[0]);

  const res = await fetch('/api/tugas', { method: 'POST', body: fd });
  if (res.ok) {
    e.target.reset();
    loadData();
  }
});

function switchTab(tab, btn) {
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  if (btn) btn.classList.add('active');
  document.getElementById('tabMateri').classList.toggle('hidden', tab !== 'materi');
  document.getElementById('tabTugas').classList.toggle('hidden', tab !== 'tugas');
}

function logout() {
  localStorage.removeItem('user');
  location.reload();
}
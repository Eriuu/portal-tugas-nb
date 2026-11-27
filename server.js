require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const express = require('express');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const scrypt = promisify(crypto.scrypt);
const BUCKET = 'berkas-kuliah';
const MAX_FILE_MB = 20;
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // sesi berlaku 8 jam
const SIGNED_URL_SECONDS = 60 * 60; // tautan unduhan berlaku 1 jam

const app = express();
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// Rahasia penanda token. Wajib diisi di .env agar sesi tetap valid setelah server restart.
let SECRET = process.env.SESSION_SECRET;
if (!SECRET) {
  SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('PERINGATAN: SESSION_SECRET belum diisi di .env. Semua sesi akan hilang saat server restart.');
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
});
const oneFile = (field) => (req, res, next) =>
  upload.single(field)(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE')
      return res.status(413).json({ error: `Ukuran file maksimal ${MAX_FILE_MB} MB.` });
    return res.status(400).json({ error: 'Upload gagal.' });
  });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* ---------- Password (scrypt, tanpa dependensi tambahan) ---------- */
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

// Mengembalikan { ok, legacy }. legacy = password lama masih plaintext di database.
async function verifyPassword(pw, stored) {
  if (typeof stored !== 'string') return { ok: false, legacy: false };
  if (stored.startsWith('scrypt$')) {
    try {
      const [, saltHex, hashHex] = stored.split('$');
      const expected = Buffer.from(hashHex, 'hex');
      const actual = await scrypt(pw, Buffer.from(saltHex, 'hex'), expected.length);
      return { ok: crypto.timingSafeEqual(actual, expected), legacy: false };
    } catch {
      return { ok: false, legacy: false };
    }
  }
  return { ok: safeEqual(pw, stored), legacy: true };
}

/* ---------- Token sesi (HMAC-SHA256) ---------- */
const sign = (body) => crypto.createHmac('sha256', SECRET).update(body).digest('base64url');

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function verifyToken(token) {
  const [body, sig] = String(token).split('.');
  if (!body || !sig || !safeEqual(sig, sign(body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp && p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

// Middleware: wajib login; jika roles diisi, role harus termasuk di dalamnya.
function auth(...roles) {
  return (req, res, next) => {
    const m = (req.headers.authorization || '').match(/^Bearer (.+)$/);
    const user = m && verifyToken(m[1]);
    if (!user) return res.status(401).json({ error: 'Sesi tidak valid, silakan login ulang.' });
    if (roles.length && !roles.includes(user.role))
      return res.status(403).json({ error: 'Anda tidak punya akses untuk aksi ini.' });
    req.user = user;
    next();
  };
}

/* ---------- Helper berkas ---------- */
async function storeFile(folder, file) {
  const safeName = file.originalname.replace(/[^\w.\-]+/g, '_').slice(-100);
  const filePath = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(filePath, file.buffer, { contentType: file.mimetype });
  if (error) throw error;
  return filePath;
}

// Kolom file_url kini menyimpan path di bucket. Data lama (URL publik penuh) tetap terbaca.
function toPath(value) {
  if (!value) return null;
  const m = String(value).match(/\/object\/(?:public|sign)\/berkas-kuliah\/([^?]+)/);
  return m ? decodeURIComponent(m[1]) : String(value);
}

async function withSignedUrls(rows) {
  const paths = rows.map((r) => toPath(r.file_url));
  const valid = paths.filter(Boolean);
  const urlByPath = new Map();
  if (valid.length) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(valid, SIGNED_URL_SECONDS);
    if (error) throw error;
    data.forEach((d) => urlByPath.set(d.path, d.signedUrl));
  }
  return rows.map((r, i) => ({ ...r, file_url: urlByPath.get(paths[i]) || null }));
}

const serverError = (res, err) => {
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
};

/* ---------- Endpoint ---------- */
// 1. Login
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password)
      return res.status(400).json({ error: 'Username dan password wajib diisi.' });

    const { data: user, error } = await supabase
      .from('users')
      .select('id, username, nama, role, password')
      .eq('username', username)
      .maybeSingle();
    if (error) return serverError(res, error);

    const check = user ? await verifyPassword(password, user.password) : { ok: false };
    if (!check.ok) return res.status(401).json({ error: 'Username atau password salah!' });

    // Migrasi otomatis: password lama (plaintext) diganti hash saat login berhasil.
    if (check.legacy) {
      const { error: upErr } = await supabase
        .from('users')
        .update({ password: await hashPassword(password) })
        .eq('id', user.id);
      if (upErr) console.error('Gagal memperbarui hash password:', upErr.message);
    }

    const profile = { id: user.id, username: user.username, nama: user.nama, role: user.role };
    const token = signToken({ ...profile, exp: Date.now() + TOKEN_TTL_MS });
    res.json({ token, user: profile });
  } catch (err) {
    serverError(res, err);
  }
});

// 2. Share materi (khusus dosen)
app.post('/api/materi', auth('dosen'), oneFile('file'), async (req, res) => {
  let filePath;
  try {
    const judul = String(req.body.judul || '').trim();
    const deskripsi = String(req.body.deskripsi || '').trim();
    if (!judul) return res.status(400).json({ error: 'Judul materi wajib diisi.' });
    if (!req.file) return res.status(400).json({ error: 'File materi wajib dipilih.' });

    filePath = await storeFile('materi', req.file);
    const { data, error } = await supabase
      .from('materi')
      .insert([{ judul, deskripsi, file_url: filePath }])
      .select();
    if (error) throw error;
    res.json({ id: data[0].id });
  } catch (err) {
    if (filePath) await supabase.storage.from(BUCKET).remove([filePath]);
    serverError(res, err);
  }
});

// 3. Ambil semua materi (harus login)
app.get('/api/materi', auth(), async (req, res) => {
  try {
    const { data, error } = await supabase.from('materi').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    res.json(await withSignedUrls(data));
  } catch (err) {
    serverError(res, err);
  }
});

// 4. Kumpul tugas (khusus mahasiswa). Nama diambil dari sesi, bukan dari input klien.
app.post('/api/tugas', auth('mahasiswa'), oneFile('file'), async (req, res) => {
  let filePath;
  try {
    const judul_tugas = String(req.body.judul_tugas || '').trim();
    if (!judul_tugas) return res.status(400).json({ error: 'Judul tugas wajib diisi.' });
    if (!req.file) return res.status(400).json({ error: 'File tugas wajib dipilih.' });

    filePath = await storeFile('tugas', req.file);
    const { data, error } = await supabase
      .from('tugas')
      .insert([{ nama_mahasiswa: req.user.nama, judul_tugas, file_url: filePath }])
      .select();
    if (error) throw error;
    res.json({ id: data[0].id });
  } catch (err) {
    if (filePath) await supabase.storage.from(BUCKET).remove([filePath]);
    serverError(res, err);
  }
});

// 5. Ambil semua tugas (harus login)
app.get('/api/tugas', auth(), async (req, res) => {
  try {
    const { data, error } = await supabase.from('tugas').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    res.json(await withSignedUrls(data));
  } catch (err) {
    serverError(res, err);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server berjalan di port ${PORT}`));

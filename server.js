require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// 1. Endpoint Login
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const { data, error } = await supabase
    .from('users')
    .select('id, username, nama, role')
    .eq('username', username)
    .eq('password', password)
    .single();

  if (error || !data) return res.status(401).json({ error: 'Username atau password salah!' });
  res.json({ user: data });
});

// 2. Endpoint Share Materi (Khusus Dosen)
app.post('/api/materi', upload.single('file'), async (req, res) => {
  try {
    const { judul, deskripsi } = req.body;
    const file = req.file;
    const fileName = `materi/${Date.now()}-${file.originalname}`;

    const { error: uploadErr } = await supabase.storage
      .from('berkas-kuliah')
      .upload(fileName, file.buffer, { contentType: file.mimetype });

    if (uploadErr) throw uploadErr;

    const { data: urlData } = supabase.storage.from('berkas-kuliah').getPublicUrl(fileName);

    const { data, error } = await supabase
      .from('materi')
      .insert([{ judul, deskripsi, file_url: urlData.publicUrl }])
      .select();

    if (error) throw error;
    res.json(data[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Ambil Semua Materi
app.get('/api/materi', async (req, res) => {
  const { data, error } = await supabase.from('materi').select('*').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// 4. Endpoint Kumpul Tugas (Khusus Mahasiswa)
app.post('/api/tugas', upload.single('file'), async (req, res) => {
  try {
    const { nama_mahasiswa, judul_tugas } = req.body;
    const file = req.file;
    const fileName = `tugas/${Date.now()}-${file.originalname}`;

    const { error: uploadErr } = await supabase.storage
      .from('berkas-kuliah')
      .upload(fileName, file.buffer, { contentType: file.mimetype });

    if (uploadErr) throw uploadErr;

    const { data: urlData } = supabase.storage.from('berkas-kuliah').getPublicUrl(fileName);

    const { data, error } = await supabase
      .from('tugas')
      .insert([{ nama_mahasiswa, judul_tugas, file_url: urlData.publicUrl }])
      .select();

    if (error) throw error;
    res.json(data[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Ambil Semua Tugas
app.get('/api/tugas', async (req, res) => {
  const { data, error } = await supabase.from('tugas').select('*').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server berjalan di port ${PORT}`));
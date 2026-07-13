const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

// Sunum ekleme/düzenleme/silme yalnızca yöneticiler tarafından yapılabilir
// (şirket genelinde paylaşılan içerik olduğu için).
function adminOnly(req, res, next) {
  if (req.user.rol !== 'Yönetici') {
    return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  next();
}

// Multer storage: backend/uploads/sunumlar/
const sunumlarDir = path.join(__dirname, '..', 'uploads', 'sunumlar');
if (!fs.existsSync(sunumlarDir)) fs.mkdirSync(sunumlarDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, sunumlarDir),
  filename: (req, file, cb) => {
    // path.basename: olası dizin bileşenlerini (path traversal) at
    const base = path.basename(file.originalname || 'dosya');
    const safeName = base.replace(/[^a-zA-Z0-9.\-_çÇğĞıİöÖşŞüÜ]/g, '_');
    const unique = `${Date.now()}_${safeName}`;
    cb(null, unique);
  },
});

// Sunum olarak yüklenmesine izin verilen dosya tipleri (PDF ve Office belgeleri)
const ALLOWED_SUNUM_MIME = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', // .pptx
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
  'application/vnd.ms-powerpoint',
  'image/png',
  'image/jpeg',
]);

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  fileFilter: (req, file, cb) => {
    if (ALLOWED_SUNUM_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Desteklenmeyen dosya tipi. Sadece PDF, PPTX, DOCX veya görsel dosyaları yüklenebilir.'));
    }
  },
});

// GET /api/sunumlar
router.get('/', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, baslik, baslik_icerik AS "baslikIcerik",
              dosya_yolu AS "dosyaYolu",
              olusturma_tarihi AS "olusturmaTarihi",
              guncellenme_tarihi AS "guncellenme_tarihi"
       FROM sunumlar
       ORDER BY olusturma_tarihi DESC`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Sunumlar GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/sunumlar/download/:id  - MUST be before /:id route
router.get('/download/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query('SELECT dosya_yolu AS "dosyaYolu", baslik FROM sunumlar WHERE id = $1', [id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Sunum bulunamadı.' });
    const { dosyaYolu, baslik } = result.rows[0];
    if (!dosyaYolu) return res.status(404).json({ error: 'Dosya yolu tanımlı değil.' });

    const ext = path.extname(dosyaYolu) || '';
    const displayName = `${baslik || 'sunum'}${ext}`;

    // uploads/sunumlar/ klasöründe dosya adına göre bak
    const filePath = path.join(sunumlarDir, path.basename(dosyaYolu));
    if (fs.existsSync(filePath)) {
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(displayName)}`);
      return res.sendFile(path.resolve(filePath));
    }

    return res.status(404).json({ error: `Dosya bulunamadı: ${path.basename(dosyaYolu)}` });
  } catch (err) {
    console.error('Sunumlar download error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/sunumlar/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `SELECT id, baslik, baslik_icerik AS "baslikIcerik",
              dosya_yolu AS "dosyaYolu",
              olusturma_tarihi AS "olusturmaTarihi",
              guncellenme_tarihi AS "guncellenme_tarihi"
       FROM sunumlar
       WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Sunum bulunamadı.' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Sunumlar GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/sunumlar  (multipart/form-data with optional file)
router.post('/', adminOnly, upload.single('dosya'), async (req, res) => {
  try {
    const { baslik, baslikIcerik } = req.body;

    if (!baslik) {
      return res.status(400).json({ error: 'Başlık zorunludur.' });
    }

    const dosyaYolu = req.file ? req.file.filename : null;

    const result = await db.query(
      `INSERT INTO sunumlar (baslik, baslik_icerik, dosya_yolu, olusturma_tarihi, guncellenme_tarihi)
       VALUES ($1, $2, $3, NOW(), NOW())
       RETURNING id, baslik, baslik_icerik AS "baslikIcerik",
                 dosya_yolu AS "dosyaYolu",
                 olusturma_tarihi AS "olusturmaTarihi",
                 guncellenme_tarihi AS "guncellenme_tarihi"`,
      [baslik, baslikIcerik || null, dosyaYolu]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Sunumlar POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/sunumlar/:id  (multipart/form-data with optional file)
router.put('/:id', adminOnly, upload.single('dosya'), async (req, res) => {
  try {
    const { id } = req.params;
    const { baslik, baslikIcerik } = req.body;

    const existing = await db.query('SELECT id, dosya_yolu FROM sunumlar WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Sunum bulunamadı.' });
    }

    const fields = [];
    const values = [];
    let idx = 1;

    if (baslik !== undefined) { fields.push(`baslik = $${idx++}`); values.push(baslik); }
    if (baslikIcerik !== undefined) { fields.push(`baslik_icerik = $${idx++}`); values.push(baslikIcerik); }

    if (req.file) {
      // Delete old file if exists
      const oldFile = existing.rows[0].dosya_yolu;
      if (oldFile) {
        const oldPath = path.join(sunumlarDir, path.basename(oldFile));
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }
      fields.push(`dosya_yolu = $${idx++}`);
      values.push(req.file.filename);
    }

    fields.push(`guncellenme_tarihi = $${idx++}`); values.push(new Date().toISOString());

    values.push(id);
    const result = await db.query(
      `UPDATE sunumlar SET ${fields.join(', ')} WHERE id = $${idx}
       RETURNING id, baslik, baslik_icerik AS "baslikIcerik",
                 dosya_yolu AS "dosyaYolu",
                 olusturma_tarihi AS "olusturmaTarihi",
                 guncellenme_tarihi AS "guncellenme_tarihi"`,
      values
    );

    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Sunumlar PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/sunumlar/:id
router.delete('/:id', adminOnly, async (req, res) => {
  try {
    const { id } = req.params;

    // Delete file from disk
    const existing = await db.query('SELECT dosya_yolu FROM sunumlar WHERE id = $1', [id]);
    if (existing.rows.length > 0 && existing.rows[0].dosya_yolu) {
      const filePath = path.join(sunumlarDir, path.basename(existing.rows[0].dosya_yolu));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }

    const result = await db.query('DELETE FROM sunumlar WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Sunum bulunamadı.' });
    }
    return res.json({ message: 'Sunum silindi.', id: result.rows[0].id });
  } catch (err) {
    console.error('Sunumlar DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
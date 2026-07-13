const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Şablon dosyaları backend/reports/ klasörüne kaydedilir
const reportsDir = path.join(__dirname, '..', 'reports');

// Dosya adını güvenli hale getirir: path traversal (../, \, mutlak yol vb.) ve
// diske zararlı özel karakterleri temizler. Sadece dosya adının kendisini (base name)
// kullanır, hiçbir dizin bileşenine izin vermez.
function safeFileName(originalname) {
  const base = path.basename(String(originalname || 'sablon.docx')).normalize('NFKC');
  const cleaned = base.replace(/[^a-zA-Z0-9._\-çÇğĞıİöÖşŞüÜ ]/g, '_');
  return cleaned || 'sablon.docx';
}

const sablonStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });
    cb(null, reportsDir);
  },
  filename: (req, file, cb) => {
    // Çakışmaları önlemek ve şablon üzerine sessizce yazılmasını engellemek için
    // zaman damgası ekliyoruz; orijinal ad path traversal'a karşı temizleniyor.
    const safe = safeFileName(file.originalname);
    cb(null, `${Date.now()}_${safe}`);
  },
});
const upload = multer({
  storage: sablonStorage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (req, file, cb) => {
    // Hem uzantı HEM mimetype .docx olmalı (mimetype istemci tarafından
    // ayarlanabildiği için tek başına güvenilir değil).
    const extOk = file.originalname.toLowerCase().endsWith('.docx');
    const mimeOk = file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (extOk && mimeOk) {
      cb(null, true);
    } else {
      cb(new Error('Sadece .docx dosyası yüklenebilir'));
    }
  },
});

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

// Şablon yükleme/güncelleme yalnızca yöneticiler tarafından yapılabilir; bu dosyalar
// TÜM danışmanların ürettiği sözleşmelerin temelini oluşturduğu için yetkisiz
// bir kullanıcının şablonu değiştirebilmesi tüm şirketi etkileyebilir.
function adminOnly(req, res, next) {
  if (req.user.rol !== 'Yönetici') {
    return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  next();
}

const SELECT_COLS_NO_BLOB = `
  id, proje_adi AS "projeAdi", firma_adi AS "firmaAdi",
  firma_vergi_dairesi AS "firmaVergiDairesi",
  firma_vergi_no AS "firmaVergiNo",
  firma_adres AS "firmaAdres",
  firma_telefon AS "firmaTelefon",
  firma_email AS "firmaEmail",
  il, ilce, mahalle, ada, parsel,
  proje_adresi AS "projeAdresi",
  sablon_adi AS "sablonAdi",
  aktif,
  olusturma_tarihi AS "olusturmaTarihi",
  olusturan_kullanici AS "olusturanKullanici",
  guncelleme_tarihi AS "guncelleme_tarihi",
  guncelleyen_kullanici AS "guncelleyenKullanici"
`;

// GET /api/projeler  - aktif projeler
router.get('/', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT ${SELECT_COLS_NO_BLOB}
       FROM proje_tanim
       WHERE aktif = true
       ORDER BY olusturma_tarihi DESC`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Projeler GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/projeler/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `SELECT ${SELECT_COLS_NO_BLOB}
       FROM proje_tanim
       WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Proje bulunamadı.' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Projeler GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/projeler  - yeni proje
// POST /api/projeler  - yeni proje (multipart/form-data ile şablon destekli)
router.post('/', adminOnly, upload.single('sablon'), async (req, res) => {
  try {
    const {
      projeAdi, firmaAdi, firmaVergiDairesi, firmaVergiNo,
      firmaAdres, firmaTelefon, firmaEmail,
      il, ilce, mahalle, ada, parsel, projeAdresi, aktif
    } = req.body;

    if (!projeAdi) {
      return res.status(400).json({ error: 'Proje adı zorunludur.' });
    }

    // Yüklenen dosya varsa sablon_adi olarak dosya adını kullan (reports'a kaydedildi)
    const sablonAdi = req.file ? req.file.filename : (req.body.sablonAdi || null);

    const result = await db.query(
      `INSERT INTO proje_tanim
         (proje_adi, firma_adi, firma_vergi_dairesi, firma_vergi_no,
          firma_adres, firma_telefon, firma_email,
          il, ilce, mahalle, ada, parsel, proje_adresi,
          sablon_adi, aktif,
          olusturma_tarihi, olusturan_kullanici)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW(),$16)
       RETURNING id`,
      [
        projeAdi, firmaAdi || null, firmaVergiDairesi || null, firmaVergiNo || null,
        firmaAdres || null, firmaTelefon || null, firmaEmail || null,
        il || null, ilce || null, mahalle || null, ada || null, parsel || null,
        projeAdresi || null, sablonAdi,
        aktif !== undefined ? aktif : true,
        req.user.adSoyad
      ]
    );

    const newId = result.rows[0].id;
    const newRecord = await db.query(
      `SELECT ${SELECT_COLS_NO_BLOB} FROM proje_tanim WHERE id = $1`,
      [newId]
    );

    return res.status(201).json(newRecord.rows[0]);
  } catch (err) {
    console.error('Projeler POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/projeler/:id
// PUT /api/projeler/:id  - güncelle (multipart/form-data ile şablon destekli)
router.put('/:id', adminOnly, upload.single('sablon'), async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await db.query('SELECT id FROM proje_tanim WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Proje bulunamadı.' });
    }

    const {
      projeAdi, firmaAdi, firmaVergiDairesi, firmaVergiNo,
      firmaAdres, firmaTelefon, firmaEmail,
      il, ilce, mahalle, ada, parsel, projeAdresi, aktif
    } = req.body;

    const fields = [];
    const values = [];
    let idx = 1;

    const addField = (col, val) => {
      if (val !== undefined) { fields.push(`${col} = $${idx++}`); values.push(val === '' ? null : val); }
    };

    addField('proje_adi', projeAdi);
    addField('firma_adi', firmaAdi);
    addField('firma_vergi_dairesi', firmaVergiDairesi);
    addField('firma_vergi_no', firmaVergiNo);
    addField('firma_adres', firmaAdres);
    addField('firma_telefon', firmaTelefon);
    addField('firma_email', firmaEmail);
    addField('il', il);
    addField('ilce', ilce);
    addField('mahalle', mahalle);
    addField('ada', ada);
    addField('parsel', parsel);
    addField('proje_adresi', projeAdresi);
    addField('aktif', aktif !== undefined ? aktif === 'true' || aktif === true : undefined);

    // Yeni şablon dosyası yüklendiyse sablon_adi güncelle
    if (req.file) {
      fields.push(`sablon_adi = $${idx++}`);
      values.push(req.file.filename);
    } else if (req.body.sablonAdi !== undefined) {
      fields.push(`sablon_adi = $${idx++}`);
      values.push(req.body.sablonAdi || null);
    }

    fields.push(`guncelleme_tarihi = $${idx++}`); values.push(new Date().toISOString());
    fields.push(`guncelleyen_kullanici = $${idx++}`); values.push(req.user.adSoyad);

    values.push(id);
    await db.query(
      `UPDATE proje_tanim SET ${fields.join(', ')} WHERE id = $${idx}`,
      values
    );

    const updatedRecord = await db.query(
      `SELECT ${SELECT_COLS_NO_BLOB} FROM proje_tanim WHERE id = $1`,
      [id]
    );

    return res.json(updatedRecord.rows[0]);
  } catch (err) {
    console.error('Projeler PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/projeler/:id  (soft delete - set aktif=false)
router.delete('/:id', adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `UPDATE proje_tanim SET aktif = false, guncelleme_tarihi = NOW(), guncelleyen_kullanici = $1
       WHERE id = $2 RETURNING id`,
      [req.user.adSoyad, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Proje bulunamadı.' });
    }
    return res.json({ message: 'Proje pasif yapıldı.', id: result.rows[0].id });
  } catch (err) {
    console.error('Projeler DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
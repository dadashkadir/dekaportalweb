const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { replaceDocx, turkceYaz, saveDocx, safeName } = require('../utils/docx');
const { isValidTcKimlikNo } = require('../utils/validation');
const path = require('path');
const fs = require('fs');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

const SELECT_COLS = `
  ps.id, ps.proje_id AS "projeId", pt.proje_adi AS "projeAdi",
  ps.blok_no AS "blokNo", ps.daire_no AS "daireNo", ps.kat_no AS "katNo",
  ps.brut_metrekare AS "brutMetrekare", ps.net_metrekare AS "netMetrekare",
  ps.alici_adi AS "aliciAdi", ps.alici_tc AS "aliciTc",
  ps.alici_adres AS "aliciAdres", ps.alici_telefon AS "aliciTelefon",
  ps.alici_email AS "aliciEmail",
  ps.satis_bedeli AS "satisBedeli",
  ps.satis_bedeli_yazi AS "satisBedeliYazi",
  ps.pesinat, ps.pesinat_yazi AS "pesinatYazi",
  ps.odeme_plani AS "odemePlani",
  ps.sozlesme_tarihi AS "sozlesmeTarihi",
  ps.sozlesme_no AS "sozlesmeNo",
  ps.word_dosya_yolu AS "wordDosyaYolu",
  ps.durum,
  ps.olusturma_tarihi AS "olusturmaTarihi",
  ps.olusturan_kullanici AS "olusturanKullanici",
  ps.guncelleme_tarihi AS "guncelleme_tarihi",
  ps.guncelleyen_kullanici AS "guncelleyenKullanici"
`;

// GET /api/projesatis  (supports ?projeId=&sadeceBenim=true)
router.get('/', async (req, res) => {
  try {
    const { projeId, sadeceBenim } = req.query;
    const isAdmin = req.user.rol === 'Yönetici';

    const conditions = [];
    const values = [];
    let idx = 1;

    if (projeId) {
      conditions.push(`ps.proje_id = $${idx++}`);
      values.push(projeId);
    }

    if (!isAdmin) {
      // Non-admins always see only their own records
      conditions.push(`ps.olusturan_kullanici = $${idx++}`);
      values.push(req.user.adSoyad);
    } else if (sadeceBenim === 'true') {
      conditions.push(`ps.olusturan_kullanici = $${idx++}`);
      values.push(req.user.adSoyad);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await db.query(
      `SELECT ${SELECT_COLS}
       FROM proje_satilik ps
       LEFT JOIN proje_tanim pt ON ps.proje_id = pt.id
       ${whereClause}
       ORDER BY ps.olusturma_tarihi DESC`,
      values
    );

    return res.json(result.rows);
  } catch (err) {
    console.error('ProjeSatis GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/projesatis/generate-word/:id  - MUST be before /:id route
router.get('/generate-word/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT olusturan_kullanici FROM proje_satilik WHERE id = $1', [id]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
      if (ownerCheck.rows[0].olusturan_kullanici !== req.user.adSoyad) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const result = await db.query(
      `SELECT ${SELECT_COLS}, pt.sablon_dosyasi, pt.sablon_adi AS "sablonAdi",
              pt.firma_adi AS "firmaAdi", pt.firma_adres AS "firmaAdres",
              pt.firma_telefon AS "firmaTelefon", pt.firma_vergi_no AS "firmaVergiNo",
              pt.firma_vergi_dairesi AS "firmaVergiDairesi",
              pt.firma_email AS "firmaEmail"
       FROM proje_satilik ps
       LEFT JOIN proje_tanim pt ON ps.proje_id = pt.id
       WHERE ps.id = $1`, [id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
    const r = result.rows[0];

    const sozlesmeDir = path.join(__dirname, '..', 'uploads', 'sozlesmeler', 'projesatis', String(id));

    // Şablonu yükle: önce sablon_adi (reports klasörü), sonra varsayılan
    let templateBuffer;
    if (r.sablonAdi) {
      const absPath = path.isAbsolute(r.sablonAdi)
        ? r.sablonAdi
        : path.join(__dirname, '..', 'reports', r.sablonAdi);
      if (fs.existsSync(absPath)) {
        templateBuffer = fs.readFileSync(absPath);
      }
    }
    if (!templateBuffer && r.sablon_dosyasi) {
      templateBuffer = Buffer.isBuffer(r.sablon_dosyasi)
        ? r.sablon_dosyasi
        : Buffer.from(r.sablon_dosyasi);
    }
    if (!templateBuffer) {
      return res.status(404).json({ error: 'Şablon dosyası bulunamadı. Proje tanımına şablon yükleyin.' });
    }

    const formatMoney = (val) => val ? Number(val).toLocaleString('tr-TR', { minimumFractionDigits: 2 }) : '0,00';
    const formatDate = (val) => val ? new Date(val).toLocaleDateString('tr-TR') : '';

    const aliciAdiSafe = safeName(r.aliciAdi || '');
    const filename = `ProjeSozlesmesi${aliciAdiSafe ? '_' + aliciAdiSafe : ''}.docx`;

    const buf = replaceDocx(templateBuffer, {
      PROJE_ADI: r.projeAdi || '',
      FIRMA_ADI: r.firmaAdi || '',
      FIRMA_ADRES: r.firmaAdres || '',
      FIRMA_TEL: r.firmaTelefon || '',
      FIRMA_EMAIL: r.firmaEmail || '',
      FIRMA_VERGI: r.firmaVergiNo || '',
      FIRMA_VERGI_NO: r.firmaVergiNo || '',
      FIRMA_VERGI_DAIRESI: r.firmaVergiDairesi || '',
      BLOK_NO: r.blokNo || '',
      DAIRE_NO: r.daireNo || '',
      KAT_NO: r.katNo ? String(r.katNo) : '',
      BRUT_M2: r.brutMetrekare ? String(r.brutMetrekare) : '',
      NET_M2: r.netMetrekare ? String(r.netMetrekare) : '',
      ALICI: r.aliciAdi || '',
      ALICI_ADI: r.aliciAdi || '',
      ALICI_TC: r.aliciTc || '',
      ALICI_TEL: r.aliciTelefon || '',
      ALICI_EMAIL: r.aliciEmail || '',
      ALICI_ADRES: r.aliciAdres || '',
      SATIS_BEDELI: formatMoney(r.satisBedeli),
      SATIS_BEDELI_YAZI: r.satisBedeliYazi || turkceYaz(r.satisBedeli),
      PESINAT: formatMoney(r.pesinat),
      PESINAT_YAZI: r.pesinatYazi || turkceYaz(r.pesinat),
      ODEME_PLANI: r.odemePlani || '',
      SOZLESME_NO: r.sozlesmeNo || '',
      SOZLESME_TARIHI: formatDate(r.sozlesmeTarihi),
      TARIH: new Date().toLocaleDateString('tr-TR'),
    });

    // Önceki .docx dosyalarını temizle ve yeni adla kaydet
    if (fs.existsSync(sozlesmeDir)) {
      fs.readdirSync(sozlesmeDir).filter(f => f.endsWith('.docx')).forEach(f => {
        try { fs.unlinkSync(path.join(sozlesmeDir, f)); } catch { /* ignore */ }
      });
    }
    saveDocx(path.join(sozlesmeDir, filename), buf);

    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    return res.send(buf);
  } catch (err) {
    console.error('ProjeSatis generate-word error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/projesatis/saved-word/:id  - MUST be before /:id route
router.get('/saved-word/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT olusturan_kullanici FROM proje_satilik WHERE id = $1', [id]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
      if (ownerCheck.rows[0].olusturan_kullanici !== req.user.adSoyad) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const sozlesmeDir = path.join(__dirname, '..', 'uploads', 'sozlesmeler', 'projesatis', String(id));
    let savedFile = null;
    if (fs.existsSync(sozlesmeDir)) {
      const files = fs.readdirSync(sozlesmeDir).filter(f => f.endsWith('.docx'));
      if (files.length > 0) savedFile = path.join(sozlesmeDir, files[0]);
    }
    if (!savedFile) {
      return res.status(404).json({ error: 'Kaydedilmiş dosya bulunamadı. Önce "Kaydet ve İndir" yapınız.' });
    }
    const filename = path.basename(savedFile);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    return res.sendFile(path.resolve(savedFile));
  } catch (err) {
    console.error('ProjeSatis saved-word error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/projesatis/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT olusturan_kullanici FROM proje_satilik WHERE id = $1', [id]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Proje satış kaydı bulunamadı.' });
      if (ownerCheck.rows[0].olusturan_kullanici !== req.user.adSoyad) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const result = await db.query(
      `SELECT ${SELECT_COLS}
       FROM proje_satilik ps
       LEFT JOIN proje_tanim pt ON ps.proje_id = pt.id
       WHERE ps.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Proje satış kaydı bulunamadı.' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('ProjeSatis GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/projesatis
router.post('/', async (req, res) => {
  try {
    const {
      projeId, blokNo, daireNo, katNo, brutMetrekare, netMetrekare,
      aliciAdi, aliciTc, aliciAdres, aliciTelefon, aliciEmail,
      satisBedeli, satisBedeliYazi, pesinat, pesinatYazi,
      odemePlani, sozlesmeTarihi, sozlesmeNo, wordDosyaYolu, durum
    } = req.body;

    if (!projeId) {
      return res.status(400).json({ error: 'projeId zorunludur.' });
    }
    if (!isValidTcKimlikNo(aliciTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const result = await db.query(
      `INSERT INTO proje_satilik
         (proje_id, blok_no, daire_no, kat_no, brut_metrekare, net_metrekare,
          alici_adi, alici_tc, alici_adres, alici_telefon, alici_email,
          satis_bedeli, satis_bedeli_yazi, pesinat, pesinat_yazi,
          odeme_plani, sozlesme_tarihi, sozlesme_no, word_dosya_yolu, durum,
          olusturma_tarihi, olusturan_kullanici)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,NOW(),$21)
       RETURNING id`,
      [
        projeId, blokNo || null, daireNo || null, katNo || null,
        brutMetrekare || null, netMetrekare || null,
        aliciAdi || null, aliciTc || null, aliciAdres || null,
        aliciTelefon || null, aliciEmail || null,
        satisBedeli || null, satisBedeliYazi || null,
        pesinat || null, pesinatYazi || null,
        odemePlani || null, sozlesmeTarihi || null,
        sozlesmeNo || null, wordDosyaYolu || null,
        durum || null, req.user.adSoyad
      ]
    );

    const newId = result.rows[0].id;
    const newRecord = await db.query(
      `SELECT ${SELECT_COLS}
       FROM proje_satilik ps
       LEFT JOIN proje_tanim pt ON ps.proje_id = pt.id
       WHERE ps.id = $1`,
      [newId]
    );

    return res.status(201).json(newRecord.rows[0]);
  } catch (err) {
    console.error('ProjeSatis POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/projesatis/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    const existing = await db.query('SELECT id, olusturan_kullanici FROM proje_satilik WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Proje satış kaydı bulunamadı.' });
    }
    if (!isAdmin && existing.rows[0].olusturan_kullanici !== req.user.adSoyad) {
      return res.status(403).json({ error: 'Bu kaydı güncelleme yetkiniz yok.' });
    }

    const {
      projeId, blokNo, daireNo, katNo, brutMetrekare, netMetrekare,
      aliciAdi, aliciTc, aliciAdres, aliciTelefon, aliciEmail,
      satisBedeli, satisBedeliYazi, pesinat, pesinatYazi,
      odemePlani, sozlesmeTarihi, sozlesmeNo, wordDosyaYolu, durum
    } = req.body;

    if (!isValidTcKimlikNo(aliciTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const fields = [];
    const values = [];
    let idx = 1;

    const addField = (col, val) => {
      if (val !== undefined) { fields.push(`${col} = $${idx++}`); values.push(val === '' ? null : val); }
    };

    addField('proje_id', projeId);
    addField('blok_no', blokNo);
    addField('daire_no', daireNo);
    addField('kat_no', katNo);
    addField('brut_metrekare', brutMetrekare);
    addField('net_metrekare', netMetrekare);
    addField('alici_adi', aliciAdi);
    addField('alici_tc', aliciTc);
    addField('alici_adres', aliciAdres);
    addField('alici_telefon', aliciTelefon);
    addField('alici_email', aliciEmail);
    addField('satis_bedeli', satisBedeli);
    addField('satis_bedeli_yazi', satisBedeliYazi);
    addField('pesinat', pesinat);
    addField('pesinat_yazi', pesinatYazi);
    addField('odeme_plani', odemePlani);
    addField('sozlesme_tarihi', sozlesmeTarihi);
    addField('sozlesme_no', sozlesmeNo);
    addField('word_dosya_yolu', wordDosyaYolu);
    addField('durum', durum);

    fields.push(`guncelleme_tarihi = $${idx++}`); values.push(new Date().toISOString());
    fields.push(`guncelleyen_kullanici = $${idx++}`); values.push(req.user.adSoyad);

    values.push(id);
    await db.query(
      `UPDATE proje_satilik SET ${fields.join(', ')} WHERE id = $${idx}`,
      values
    );

    const updatedRecord = await db.query(
      `SELECT ${SELECT_COLS}
       FROM proje_satilik ps
       LEFT JOIN proje_tanim pt ON ps.proje_id = pt.id
       WHERE ps.id = $1`,
      [id]
    );

    return res.json(updatedRecord.rows[0]);
  } catch (err) {
    console.error('ProjeSatis PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/projesatis/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const check = await db.query('SELECT olusturan_kullanici FROM proje_satilik WHERE id = $1', [id]);
      if (check.rows.length === 0) return res.status(404).json({ error: 'Proje satış kaydı bulunamadı.' });
      if (check.rows[0].olusturan_kullanici !== req.user.adSoyad) {
        return res.status(403).json({ error: 'Bu kaydı silme yetkiniz yok.' });
      }
    }

    const result = await db.query('DELETE FROM proje_satilik WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Proje satış kaydı bulunamadı.' });
    }
    return res.json({ message: 'Proje satış kaydı silindi.', id: result.rows[0].id });
  } catch (err) {
    console.error('ProjeSatis DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
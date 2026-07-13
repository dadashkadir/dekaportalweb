const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { replaceDocx, turkceYaz, saveDocx, safeName, markBold } = require('../utils/docx');
const path = require('path');
const fs = require('fs');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));
router.param('kiralikId', validateNumericParam('kiralikId'));

// GET /api/sozlesme/maddeler  - standart kira sözleşme maddeleri
router.get('/maddeler', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, madde_no AS "maddeNo", madde_baslik AS "maddeBaslik",
              madde_icerik AS "maddeIcerik", aktif, sira_no AS "siraNo"
       FROM standart_sozlesme_maddeleri
       WHERE aktif = true
       ORDER BY sira_no`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Sozlesme maddeler GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/sozlesme/kiralik/:kiralikId  - kiralik'e ait sözleşmeler
router.get('/kiralik/:kiralikId', async (req, res) => {
  try {
    const { kiralikId } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const kiralikCheck = await db.query('SELECT kayit_kullanici FROM kiralik WHERE id = $1', [kiralikId]);
      if (kiralikCheck.rows.length === 0) return res.status(404).json({ error: 'Kiralık kayıt bulunamadı.' });
      if (kiralikCheck.rows[0].kayit_kullanici !== req.user.adSoyad && kiralikCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const result = await db.query(
      `SELECT id, kiralik_id AS "kiralikId", sozlesme_no AS "sozlesmeNo",
              maddeler, pdf_yolu AS "pdfYolu",
              olusturan_kullanici AS "olusturanKullanici",
              secili_maddeler AS "seciliMaddeler",
              ek_maddeler AS "ekMaddeler",
              upd_user AS "updUser", upd_date AS "updDate",
              sozlesme_tarihi AS "sozlesmeTarihi"
       FROM kira_sozlesme
       WHERE kiralik_id = $1
       ORDER BY id DESC`,
      [kiralikId]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Sozlesme kiralik GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/sozlesme/:id/maddeler  - sözleşmeye ait madde detayları
router.get('/:id/maddeler', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `SELECT id, sozlesme_id AS "sozlesmeId",
              madde_sira_no AS "maddeSiraNo",
              madde_id AS "maddeId",
              madde_baslik AS "maddeBaslik",
              madde_icerik AS "maddeIcerik",
              olusturma_tarihi AS "olusturmaTarihi",
              guncellenme_tarihi AS "guncellenme_tarihi"
       FROM kira_sozlesme_madde_detay
       WHERE sozlesme_id = $1
       ORDER BY madde_sira_no`,
      [id]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Sozlesme madde detay GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/sozlesme/generate-word/:kiralikId
router.get('/generate-word/:kiralikId', async (req, res) => {
  try {
    const { kiralikId } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT kayit_kullanici FROM kiralik WHERE id = $1', [kiralikId]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
      if (ownerCheck.rows[0].kayit_kullanici !== req.user.adSoyad && ownerCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    // Kiralik verisini il/ilce isimleriyle birlikte al
    const kiralikResult = await db.query(
      `SELECT k.*, il.il_adi AS "ilAdi", ilc.ilce_adi AS "ilceAdi", e.tip_adi AS "emlakTipiAdi"
       FROM kiralik k
       LEFT JOIN iller il ON k.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON k.ilce_id = ilc.ilce_id
       LEFT JOIN emlaktipi e ON k.emlaktipiid = e.id
       WHERE k.id = $1`, [kiralikId]
    );
    if (kiralikResult.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
    const k = kiralikResult.rows[0];

    // En son sözleşmeyi al
    const sozlesmeResult = await db.query(
      `SELECT * FROM kira_sozlesme WHERE kiralik_id = $1 ORDER BY id DESC LIMIT 1`, [kiralikId]
    );
    const sozlesme = sozlesmeResult.rows[0];

    // Klasör yolu
    const sozlesmeDir = path.join(__dirname, '..', 'uploads', 'sozlesmeler', 'kiralik', String(kiralikId));

    // Maddeler metnini oluştur
    let maddelerText = '';
    if (sozlesme) {
      const maddeDetayResult = await db.query(
        `SELECT madde_sira_no, madde_icerik FROM kira_sozlesme_madde_detay
         WHERE sozlesme_id = $1 ORDER BY madde_sira_no`, [sozlesme.id]
      );
      if (maddeDetayResult.rows.length > 0) {
        maddelerText = maddeDetayResult.rows.map((m, i) => `${i+1}. ${m.madde_icerik}`).join('\n');
      } else if (sozlesme.secili_maddeler) {
        const ids = sozlesme.secili_maddeler.split(',').map(s => parseInt(s.trim())).filter(Boolean);
        if (ids.length > 0) {
          const stdResult = await db.query(
            `SELECT madde_icerik FROM standart_sozlesme_maddeleri WHERE id = ANY($1) ORDER BY sira_no`, [ids]
          );
          maddelerText = stdResult.rows.map((m, i) => `${i+1}. ${m.madde_icerik}`).join('\n');
        }
      }
      if (sozlesme.ek_maddeler) {
        const ekLines = sozlesme.ek_maddeler.split('\n').filter(l => l.trim());
        const startNo = maddelerText ? maddelerText.split('\n').length + 1 : 1;
        ekLines.forEach((line, i) => { maddelerText += `\n${startNo + i}. ${line.trim()}`; });
      }
    } else {
      const allResult = await db.query(`SELECT madde_icerik FROM standart_sozlesme_maddeleri WHERE aktif = true ORDER BY sira_no`);
      maddelerText = allResult.rows.map((m, i) => `${i+1}. ${m.madde_icerik}`).join('\n');
    }

    const templatePath = path.join(__dirname, '..', 'reports', 'KiraSozlesmeSablon.docx');
    if (!fs.existsSync(templatePath)) return res.status(404).json({ error: 'Şablon dosyası bulunamadı' });

    const formatMoney = (val) => val ? Number(val).toLocaleString('tr-TR', { minimumFractionDigits: 2 }) : '0,00';
    const formatDate = (val) => {
      if (!val) return '';
      const d = new Date(val);
      // Postgres "date" değerleri UTC gece yarısı olarak döner; sunucunun yerel
      // saat dilimine göre toLocaleDateString kullanmak bir gün kaymaya yol açabiliyordu.
      // Bu yüzden tarih parçalarını UTC'den okuyoruz.
      const gun = String(d.getUTCDate()).padStart(2, '0');
      const ay = String(d.getUTCMonth() + 1).padStart(2, '0');
      const yil = d.getUTCFullYear();
      return `${gun}.${ay}.${yil}`;
    };

    // Madde içeriklerindeki alt placeholder'ları bold+underline olarak değiştir
    const kiraSubMap = {
      KIRAYA_VEREN: k.kiraya_veren || '',
      KIRALAYAN: k.kiralayan_adi || '',
      IL: k.ilAdi || '',
      ILCE: k.ilceAdi || '',
      ADRES: k.adres || '',
      YILLIK_TUTAR: formatMoney(k.yillik_tutar),
      AYLIK_TUTAR: formatMoney(k.aylik_tutar),
      YILLIK_TUTAR_YAZI: turkceYaz(k.yillik_tutar),
      AYLIK_TUTAR_YAZI: turkceYaz(k.aylik_tutar),
      ODEME_SEKLI: k.odeme_sekli || '',
      IBAN: k.iban_no || '',
      KIRA_BASLANGIC: formatDate(k.kira_tarihi),
      KIRA_BITIS: formatDate(k.kira_bitis_tarihi),
      KIRA_AMAC: k.kira_amac || 'Mesken',
      EMLAKTIPI: k.emlakTipiAdi || '',
      EMLAK_TIPI: k.emlakTipiAdi || '',
      KIRA_SURESI: k.kira_sure || '',
      DEMIRBAS: k.kira_demirbas || '',
      TARIH: new Date().toLocaleDateString('tr-TR'),
    };
    for (const [key, val] of Object.entries(kiraSubMap)) {
      maddelerText = maddelerText.split(`{${key}}`).join(markBold(val));
    }

    const templateBuffer = fs.readFileSync(templatePath);

    // boldMap: tek değer alanlar → bold+underline olarak yazdırılır
    // plainMap: uzun metin → normal (ama içindeki markBold() kısımları bold)
    const buf = replaceDocx(
      templateBuffer,
      {
        IL: k.ilAdi || '',
        ILCE: k.ilceAdi || '',
        ADRES: k.adres || '',
        KIRAYA_VEREN: k.kiraya_veren || '',
        KIRAYA_VEREN_TC: k.kiraya_veren_tc ? String(k.kiraya_veren_tc) : '',
        KIRAYA_VEREN_TEL: k.kiraya_veren_tel || '',
        KIRALAYAN: k.kiralayan_adi || '',
        KIRALAYAN_TC: k.kiralayan_tc ? String(k.kiralayan_tc) : '',
        KIRALAYAN_TEL: k.kiralayan_tel || '',
        YILLIK_TUTAR: formatMoney(k.yillik_tutar),
        AYLIK_TUTAR: formatMoney(k.aylik_tutar),
        YILLIK_TUTAR_YAZI: turkceYaz(k.yillik_tutar),
        AYLIK_TUTAR_YAZI: turkceYaz(k.aylik_tutar),
        ODEME_SEKLI: k.odeme_sekli || '',
        IBAN: k.iban_no || '',
        KIRA_BASLANGIC: formatDate(k.kira_tarihi),
        KIRA_BITIS: formatDate(k.kira_bitis_tarihi),
        KIRA_AMAC: k.kira_amac || 'Mesken',
        TARIH: new Date().toLocaleDateString('tr-TR'),
        EMLAKTIPI: k.emlakTipiAdi || '',
        EMLAK_TIPI: k.emlakTipiAdi || '',
        KIRA_SURESI: k.kira_sure || '',
        DEMIRBAS: k.kira_demirbas || '',
      },
      {
        // MADDELER normal metin olarak yazılır
        MADDELER: maddelerText,
      }
    );

    // Dosya adı: KiraSozlesmesi_{kiralayan}_{kirayaVeren}.docx
    const kiralayanAd = safeName(k.kiralayan_adi);
    const kirayaVerenAd = safeName(k.kiraya_veren);
    const filename = `KiraSozlesmesi${kiralayanAd ? '_' + kiralayanAd : ''}${kirayaVerenAd ? '_' + kirayaVerenAd : ''}.docx`;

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
    console.error('Generate word (kira) error:', err.stack || err.message);
    return res.status(500).json({ error: 'Word belgesi oluşturulurken bir hata oluştu.' });
  }
});

// GET /api/sozlesme/saved-word/:kiralikId  - kaydedilmiş Word dosyasını döndür (yeniden üretme)
router.get('/saved-word/:kiralikId', async (req, res) => {
  try {
    const { kiralikId } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT kayit_kullanici FROM kiralik WHERE id = $1', [kiralikId]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
      if (ownerCheck.rows[0].kayit_kullanici !== req.user.adSoyad && ownerCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const sozlesmeDir = path.join(__dirname, '..', 'uploads', 'sozlesmeler', 'kiralik', String(kiralikId));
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
    console.error('Saved word (kira) error:', err.message);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/sozlesme/:id  - tek sözleşme
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';
    const result = await db.query(
      `SELECT ks.id, ks.kiralik_id AS "kiralikId", ks.sozlesme_no AS "sozlesmeNo",
              ks.maddeler, ks.pdf_yolu AS "pdfYolu",
              ks.olusturan_kullanici AS "olusturanKullanici",
              ks.secili_maddeler AS "seciliMaddeler",
              ks.ek_maddeler AS "ekMaddeler",
              ks.upd_user AS "updUser", ks.upd_date AS "updDate",
              ks.sozlesme_tarihi AS "sozlesmeTarihi",
              k.kayit_kullanici AS "kiralikKayitKullanici"
       FROM kira_sozlesme ks
       LEFT JOIN kiralik k ON k.id = ks.kiralik_id
       WHERE ks.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Sözleşme bulunamadı.' });
    }
    const row = result.rows[0];
    if (!isAdmin && row.kiralikKayitKullanici !== req.user.adSoyad && row.kiralikKayitKullanici !== req.user.userKodu) {
      return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
    }
    delete row.kiralikKayitKullanici;
    return res.json(row);
  } catch (err) {
    console.error('Sozlesme GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/sozlesme  - yeni kira sözleşmesi
router.post('/', async (req, res) => {
  try {
    const {
      kiralikId, sozlesmeNo, maddeler, pdfYolu,
      seciliMaddeler, ekMaddeler, sozlesmeTarihi, maddelerIcerik
    } = req.body;

    if (!kiralikId) {
      return res.status(400).json({ error: 'kiralikId zorunludur.' });
    }

    const result = await db.query(
      `INSERT INTO kira_sozlesme
         (kiralik_id, sozlesme_no, maddeler, pdf_yolu,
          olusturan_kullanici, secili_maddeler, ek_maddeler,
          upd_user, upd_date, sozlesme_tarihi)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$5,NOW(),$8)
       RETURNING id, kiralik_id AS "kiralikId", sozlesme_no AS "sozlesmeNo",
                 maddeler, pdf_yolu AS "pdfYolu",
                 olusturan_kullanici AS "olusturanKullanici",
                 secili_maddeler AS "seciliMaddeler",
                 ek_maddeler AS "ekMaddeler",
                 upd_user AS "updUser", upd_date AS "updDate",
                 sozlesme_tarihi AS "sozlesmeTarihi"`,
      [
        kiralikId, sozlesmeNo || null, maddeler || null, pdfYolu || null,
        req.user.adSoyad, seciliMaddeler || null, ekMaddeler || null,
        sozlesmeTarihi || null
      ]
    );

    const newSozlesme = result.rows[0];

    if (Array.isArray(maddelerIcerik) && maddelerIcerik.length > 0) {
      await db.query('DELETE FROM kira_sozlesme_madde_detay WHERE sozlesme_id = $1', [newSozlesme.id]);
      for (const m of maddelerIcerik) {
        await db.query(
          `INSERT INTO kira_sozlesme_madde_detay (sozlesme_id, madde_id, madde_sira_no, madde_baslik, madde_icerik, olusturma_tarihi)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [newSozlesme.id, m.maddeId || null, m.siraNo || 0, m.maddeBaslik || '', m.maddeIcerik || '']
        );
      }
    }

    return res.status(201).json(newSozlesme);
  } catch (err) {
    console.error('Sozlesme POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/sozlesme/:id  - kira sözleşmesi güncelle
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await db.query('SELECT id FROM kira_sozlesme WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Sözleşme bulunamadı.' });
    }

    const {
      sozlesmeNo, maddeler, pdfYolu,
      seciliMaddeler, ekMaddeler, sozlesmeTarihi, maddelerIcerik
    } = req.body;

    const fields = [];
    const values = [];
    let idx = 1;

    const addField = (col, val) => {
      if (val !== undefined) { fields.push(`${col} = $${idx++}`); values.push(val === '' ? null : val); }
    };

    addField('sozlesme_no', sozlesmeNo);
    addField('maddeler', maddeler);
    addField('pdf_yolu', pdfYolu);
    addField('secili_maddeler', seciliMaddeler);
    addField('ek_maddeler', ekMaddeler);
    addField('sozlesme_tarihi', sozlesmeTarihi);

    fields.push(`upd_user = $${idx++}`); values.push(req.user.adSoyad);
    fields.push(`upd_date = $${idx++}`); values.push(new Date().toISOString());

    values.push(id);
    const result = await db.query(
      `UPDATE kira_sozlesme SET ${fields.join(', ')} WHERE id = $${idx}
       RETURNING id, kiralik_id AS "kiralikId", sozlesme_no AS "sozlesmeNo",
                 maddeler, pdf_yolu AS "pdfYolu",
                 olusturan_kullanici AS "olusturanKullanici",
                 secili_maddeler AS "seciliMaddeler",
                 ek_maddeler AS "ekMaddeler",
                 upd_user AS "updUser", upd_date AS "updDate",
                 sozlesme_tarihi AS "sozlesmeTarihi"`,
      values
    );

    const updatedSozlesme = result.rows[0];

    if (Array.isArray(maddelerIcerik) && maddelerIcerik.length > 0) {
      await db.query('DELETE FROM kira_sozlesme_madde_detay WHERE sozlesme_id = $1', [id]);
      for (const m of maddelerIcerik) {
        await db.query(
          `INSERT INTO kira_sozlesme_madde_detay (sozlesme_id, madde_id, madde_sira_no, madde_baslik, madde_icerik, olusturma_tarihi)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [id, m.maddeId || null, m.siraNo || 0, m.maddeBaslik || '', m.maddeIcerik || '']
        );
      }
    }

    return res.json(updatedSozlesme);
  } catch (err) {
    console.error('Sozlesme PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/sozlesme/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const check = await db.query('SELECT olusturan_kullanici FROM kira_sozlesme WHERE id = $1', [id]);
      if (check.rows.length === 0) return res.status(404).json({ error: 'Sözleşme bulunamadı.' });
      if (check.rows[0].olusturan_kullanici !== req.user.adSoyad) {
        return res.status(403).json({ error: 'Bu kaydı silme yetkiniz yok.' });
      }
    }

    await db.query('DELETE FROM kira_sozlesme_madde_detay WHERE sozlesme_id = $1', [id]);
    const result = await db.query('DELETE FROM kira_sozlesme WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Sözleşme bulunamadı.' });
    return res.json({ message: 'Sözleşme silindi.', id: result.rows[0].id });
  } catch (err) {
    console.error('Sozlesme DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
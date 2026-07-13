const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { replaceDocx, turkceYaz, saveDocx, markBold, safeName } = require('../utils/docx');
const { isValidTcKimlikNo } = require('../utils/validation');
const path = require('path');
const fs = require('fs');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));
router.param('satilikId', validateNumericParam('satilikId'));

// GET /api/satissozlesme/maddeler  - standart satış sözleşme maddeleri
router.get('/maddeler', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, madde_no AS "maddeNo", madde_baslik AS "maddeBaslik",
              madde_icerik AS "maddeIcerik", aktif, sira_no AS "siraNo"
       FROM standart_satis_sozlesme_maddeleri
       WHERE aktif = true
       ORDER BY sira_no`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Satis sozlesme maddeler GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/satissozlesme/satilik/:satilikId  - satılık'a ait sözleşmeler
router.get('/satilik/:satilikId', async (req, res) => {
  try {
    const { satilikId } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const satilikCheck = await db.query('SELECT kayit_kullanici FROM satilik WHERE id = $1', [satilikId]);
      if (satilikCheck.rows.length === 0) return res.status(404).json({ error: 'Satılık kayıt bulunamadı.' });
      if (satilikCheck.rows[0].kayit_kullanici !== req.user.adSoyad && satilikCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const result = await db.query(
      `SELECT id, satilik_id AS "satilikId", sozlesme_no AS "sozlesmeNo",
              satici_adi AS "saticiAdi", satici_tc AS "saticiTc",
              alici_adi AS "aliciAdi", alici_tc AS "aliciTc",
              adres, il, ilce, mevki, ada_no AS "adaNo", parsel_no AS "parselNo",
              daire_no AS "daireNo", satis_tutari AS "satisTutari",
              baglanma_parasi AS "baglanmaParasi",
              satici_komisyon_orani AS "saticiKomisyonOrani",
              alici_komisyon_orani AS "aliciKomisyonOrani",
              maddeler, pdf_yolu AS "pdfYolu",
              olusturan_kullanici AS "olusturanKullanici",
              secili_maddeler AS "seciliMaddeler",
              ek_maddeler AS "ekMaddeler",
              upd_user AS "updUser", upd_date AS "updDate",
              sozlesme_tarihi AS "sozlesmeTarihi"
       FROM satis_sozlesme
       WHERE satilik_id = $1
       ORDER BY id DESC`,
      [satilikId]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Satis sozlesme satilik GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/satissozlesme/generate-word/:satilikId  - MUST be before /:id
router.get('/generate-word/:satilikId', async (req, res) => {
  try {
    const { satilikId } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT kayit_kullanici FROM satilik WHERE id = $1', [satilikId]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
      if (ownerCheck.rows[0].kayit_kullanici !== req.user.adSoyad && ownerCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const satilikResult = await db.query(
      `SELECT s.*, il.il_adi AS "ilAdi", ilc.ilce_adi AS "ilceAdi", e.tip_adi AS "emlakTipiAdi"
       FROM satilik s
       LEFT JOIN iller il ON s.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON s.ilce_id = ilc.ilce_id
       LEFT JOIN emlaktipi e ON s.emlaktipiid = e.id
       WHERE s.id = $1`, [satilikId]
    );
    if (satilikResult.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
    const s = satilikResult.rows[0];

    const sozlesmeResult = await db.query(
      `SELECT * FROM satis_sozlesme WHERE satilik_id = $1 ORDER BY id DESC LIMIT 1`, [satilikId]
    );
    const sozlesme = sozlesmeResult.rows[0];

    const sozlesmeDir = path.join(__dirname, '..', 'uploads', 'sozlesmeler', 'satilik', String(satilikId));

    let maddelerText = '';
    if (sozlesme) {
      const maddeDetayResult = await db.query(
        `SELECT madde_sira_no, madde_icerik FROM satis_sozlesme_madde_detay
         WHERE sozlesme_id = $1 ORDER BY madde_sira_no`, [sozlesme.id]
      );
      if (maddeDetayResult.rows.length > 0) {
        maddelerText = maddeDetayResult.rows.map((m, i) => `${i+1}. ${m.madde_icerik}`).join('\n');
      } else if (sozlesme.secili_maddeler) {
        const ids = sozlesme.secili_maddeler.split(',').map(str => parseInt(str.trim())).filter(Boolean);
        if (ids.length > 0) {
          const stdResult = await db.query(
            `SELECT madde_icerik FROM standart_satis_sozlesme_maddeleri WHERE id = ANY($1) ORDER BY sira_no`, [ids]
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
      const allResult = await db.query(`SELECT madde_icerik FROM standart_satis_sozlesme_maddeleri WHERE aktif = true ORDER BY sira_no`);
      maddelerText = allResult.rows.map((m, i) => `${i+1}. ${m.madde_icerik}`).join('\n');
    }

    const templatePath = path.join(__dirname, '..', 'reports', 'SatlikSozlesmeSablon.docx');
    if (!fs.existsSync(templatePath)) return res.status(404).json({ error: 'Şablon dosyası bulunamadı' });

    const formatMoney = (val) => val ? Number(val).toLocaleString('tr-TR', { minimumFractionDigits: 2 }) : '0,00';
    const formatDate = (val) => val ? new Date(val).toLocaleDateString('tr-TR') : '';

    const satisTutari = sozlesme ? (sozlesme.satis_tutari || 0) : 0;
    const baglanmaParasi = sozlesme ? (sozlesme.baglanma_parasi || s.kapora || 0) : (s.kapora || 0);
    const saticiKomisyon = sozlesme ? (sozlesme.satici_komisyon_orani || 0) : 0;
    const aliciKomisyon = sozlesme ? (sozlesme.alici_komisyon_orani || 0) : 0;

    // Madde içeriklerindeki alt placeholder'ları bold+underline olarak değiştir
    const subMap = {
      SATIS_TUTARI: formatMoney(satisTutari),
      SATIS_TUTARI_YAZI: turkceYaz(satisTutari),
      BAGLANMA_PARASI: formatMoney(baglanmaParasi),
      BAGLANMA_PARASI_YAZI: turkceYaz(baglanmaParasi),
      SATICI_AD: sozlesme ? (sozlesme.satici_adi || s.satici_adi || '') : (s.satici_adi || ''),
      ALICI_AD: sozlesme ? (sozlesme.alici_adi || s.alici_adi || '') : (s.alici_adi || ''),
      SATICI: sozlesme ? (sozlesme.satici_adi || s.satici_adi || '') : (s.satici_adi || ''),
      ALICI: sozlesme ? (sozlesme.alici_adi || s.alici_adi || '') : (s.alici_adi || ''),
      SATICI_TC: (sozlesme && sozlesme.satici_tc) ? String(sozlesme.satici_tc) : (s.satici_tc ? String(s.satici_tc) : ''),
      ALICI_TC: (sozlesme && sozlesme.alici_tc) ? String(sozlesme.alici_tc) : (s.alici_tc ? String(s.alici_tc) : ''),
      KOMISYON_SATICI: formatMoney(satisTutari * saticiKomisyon / 100),
      KOMISYON_ALICI: formatMoney(satisTutari * aliciKomisyon / 100),
      SATICI_KOMISYON_ORANI: saticiKomisyon ? String(saticiKomisyon) : '2',
      ALICI_KOMISYON_ORANI: aliciKomisyon ? String(aliciKomisyon) : '2',
      TARIH: new Date().toLocaleDateString('tr-TR'),
    };
    for (const [k, v] of Object.entries(subMap)) {
      maddelerText = maddelerText.split(`{${k}}`).join(markBold(v));
    }

    const aliciAdi = sozlesme ? (sozlesme.alici_adi || s.alici_adi || '') : (s.alici_adi || '');
    const saticiAdi = sozlesme ? (sozlesme.satici_adi || s.satici_adi || '') : (s.satici_adi || '');
    const aliciAdiSafe = safeName(aliciAdi);
    const saticiAdiSafe = safeName(saticiAdi);
    const filename = `SatisSozlesmesi${aliciAdiSafe ? '_' + aliciAdiSafe : ''}${saticiAdiSafe ? '_' + saticiAdiSafe : ''}.docx`;

    const templateBuffer = fs.readFileSync(templatePath);
    const boldMap = {
      IL: s.ilAdi || '',
      ILCE: s.ilceAdi || '',
      ADRES: s.adres || '',
      SATICI: saticiAdi,
      SATICI_AD: saticiAdi,
      SATICI_TC: (sozlesme && sozlesme.satici_tc) ? String(sozlesme.satici_tc) : (s.satici_tc ? String(s.satici_tc) : ''),
      ALICI: aliciAdi,
      ALICI_AD: aliciAdi,
      ALICI_TC: (sozlesme && sozlesme.alici_tc) ? String(sozlesme.alici_tc) : (s.alici_tc ? String(s.alici_tc) : ''),
      KOMISYONCU: s.komisyoncu_adi || '',
      MEVKI: s.mevki || '',
      MAHALLE: s.mevki || '',
      ADA: s.ada_no || '',
      PARSEL: s.parsel_no || '',
      ADA_NO: s.ada_no || '',
      PARSEL_NO: s.parsel_no || '',
      DAIRE_NO: s.daire_no || '',
      NEVI: s.nevi || '',
      ANAPARA: formatMoney(s.anapara),
      PESINAT: formatMoney(s.pesinat),
      KALAN: formatMoney(s.kalan),
      DB_KREDI: formatMoney(s.dbkredi),
      KAPORA: formatMoney(s.kapora),
      TAKSIT_SAYISI: s.taksit_sayisi ? String(s.taksit_sayisi) : '',
      TAKSIT_TUTARI: formatMoney(s.taksit_tutari),
      TAKSIT_BASLANGIC: formatDate(s.taksit_baslangic_tarihi),
      EMLAKTIPI: s.emlakTipiAdi || '',
      SATIS_TUTARI: formatMoney(satisTutari),
      SATIS_TUTARI_YAZI: turkceYaz(satisTutari),
      BAGLANMA_PARASI: formatMoney(baglanmaParasi),
      BAGLANMA_PARASI_YAZI: turkceYaz(baglanmaParasi),
      SOZLESME_NO: sozlesme ? (sozlesme.sozlesme_no || '') : '',
      KOMISYON_SATICI: formatMoney(satisTutari * saticiKomisyon / 100),
      KOMISYON_ALICI: formatMoney(satisTutari * aliciKomisyon / 100),
      SATICI_KOMISYON_ORANI: saticiKomisyon ? String(saticiKomisyon) : '2',
      ALICI_KOMISYON_ORANI: aliciKomisyon ? String(aliciKomisyon) : '2',
      TARIH: new Date().toLocaleDateString('tr-TR'),
      SOZLESME_TARIHI: sozlesme && sozlesme.sozlesme_tarihi ? formatDate(sozlesme.sozlesme_tarihi) : new Date().toLocaleDateString('tr-TR'),
    };
    const buf = replaceDocx(templateBuffer, boldMap, { MADDELER: maddelerText });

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
    console.error('Generate word (satis) error:', err.stack || err.message);
    return res.status(500).json({ error: 'Word belgesi oluşturulurken bir hata oluştu.' });
  }
});

// GET /api/satissozlesme/saved-word/:satilikId  - kaydedilmiş Word dosyasını döndür
router.get('/saved-word/:satilikId', async (req, res) => {
  try {
    const { satilikId } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT kayit_kullanici FROM satilik WHERE id = $1', [satilikId]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Kayıt bulunamadı' });
      if (ownerCheck.rows[0].kayit_kullanici !== req.user.adSoyad && ownerCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const sozlesmeDir = path.join(__dirname, '..', 'uploads', 'sozlesmeler', 'satilik', String(satilikId));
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
    console.error('Saved word (satis) error:', err.message);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/satissozlesme/:id/maddeler  - sözleşmeye ait madde detayları
router.get('/:id/maddeler', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `SELECT id, sozlesme_id AS "sozlesmeId",
              madde_sira_no AS "maddeSiraNo",
              madde_id AS "maddeId",
              madde_baslik AS "maddeBaslik",
              madde_icerik AS "maddeIcerik",
              olusturma_tarihi AS "olusturmaTarihi"
       FROM satis_sozlesme_madde_detay
       WHERE sozlesme_id = $1
       ORDER BY madde_sira_no`,
      [id]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Satis sozlesme madde detay GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/satissozlesme/:id  - tek sözleşme
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';
    const result = await db.query(
      `SELECT id, satilik_id AS "satilikId", sozlesme_no AS "sozlesmeNo",
              satici_adi AS "saticiAdi", satici_tc AS "saticiTc",
              alici_adi AS "aliciAdi", alici_tc AS "aliciTc",
              adres, il, ilce, mevki, ada_no AS "adaNo", parsel_no AS "parselNo",
              daire_no AS "daireNo", satis_tutari AS "satisTutari",
              baglanma_parasi AS "baglanmaParasi",
              satici_komisyon_orani AS "saticiKomisyonOrani",
              alici_komisyon_orani AS "aliciKomisyonOrani",
              maddeler, pdf_yolu AS "pdfYolu",
              olusturan_kullanici AS "olusturanKullanici",
              secili_maddeler AS "seciliMaddeler",
              ek_maddeler AS "ekMaddeler",
              upd_user AS "updUser", upd_date AS "updDate",
              sozlesme_tarihi AS "sozlesmeTarihi"
       FROM satis_sozlesme
       WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Satış sözleşmesi bulunamadı.' });
    }
    const row = result.rows[0];
    if (!isAdmin && row.olusturanKullanici !== req.user.adSoyad && row.olusturanKullanici !== req.user.userKodu) {
      return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
    }
    return res.json(row);
  } catch (err) {
    console.error('Satis sozlesme GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/satissozlesme  - yeni satış sözleşmesi
router.post('/', async (req, res) => {
  try {
    const {
      satilikId, sozlesmeNo, saticiAdi, saticiTc, aliciAdi, aliciTc,
      adres, il, ilce, mevki, adaNo, parselNo, daireNo, satisTutari,
      baglanmaParasi, saticiKomisyonOrani, aliciKomisyonOrani,
      maddeler, pdfYolu, seciliMaddeler, ekMaddeler, sozlesmeTarihi, maddelerIcerik
    } = req.body;

    if (!satilikId) {
      return res.status(400).json({ error: 'satilikId zorunludur.' });
    }
    if (!isValidTcKimlikNo(saticiTc) || !isValidTcKimlikNo(aliciTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const result = await db.query(
      `INSERT INTO satis_sozlesme
         (satilik_id, sozlesme_no, satici_adi, satici_tc, alici_adi, alici_tc,
          adres, il, ilce, mevki, ada_no, parsel_no, daire_no, satis_tutari,
          baglanma_parasi, satici_komisyon_orani, alici_komisyon_orani,
          maddeler, pdf_yolu, olusturan_kullanici, secili_maddeler, ek_maddeler,
          upd_user, upd_date, sozlesme_tarihi)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$20,NOW(),$23)
       RETURNING id, satilik_id AS "satilikId", sozlesme_no AS "sozlesmeNo",
                 satici_adi AS "saticiAdi", satici_tc AS "saticiTc",
                 alici_adi AS "aliciAdi", alici_tc AS "aliciTc",
                 adres, il, ilce, mevki, ada_no AS "adaNo", parsel_no AS "parselNo",
                 daire_no AS "daireNo", satis_tutari AS "satisTutari",
                 baglanma_parasi AS "baglanmaParasi",
                 satici_komisyon_orani AS "saticiKomisyonOrani",
                 alici_komisyon_orani AS "aliciKomisyonOrani",
                 maddeler, pdf_yolu AS "pdfYolu",
                 olusturan_kullanici AS "olusturanKullanici",
                 secili_maddeler AS "seciliMaddeler",
                 ek_maddeler AS "ekMaddeler",
                 upd_user AS "updUser", upd_date AS "updDate",
                 sozlesme_tarihi AS "sozlesmeTarihi"`,
      [
        satilikId, sozlesmeNo || null, saticiAdi || null, saticiTc || null,
        aliciAdi || null, aliciTc || null, adres || null, il || null,
        ilce || null, mevki || null, adaNo || null, parselNo || null,
        daireNo || null, satisTutari || null, baglanmaParasi || null,
        saticiKomisyonOrani || null, aliciKomisyonOrani || null,
        maddeler || null, pdfYolu || null, req.user.adSoyad,
        seciliMaddeler || null, ekMaddeler || null, sozlesmeTarihi || null
      ]
    );

    const newSozlesme = result.rows[0];

    if (Array.isArray(maddelerIcerik) && maddelerIcerik.length > 0) {
      await db.query('DELETE FROM satis_sozlesme_madde_detay WHERE sozlesme_id = $1', [newSozlesme.id]);
      for (const m of maddelerIcerik) {
        await db.query(
          `INSERT INTO satis_sozlesme_madde_detay (sozlesme_id, madde_id, madde_sira_no, madde_baslik, madde_icerik, olusturma_tarihi)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [newSozlesme.id, m.maddeId || null, m.siraNo || 0, m.maddeBaslik || '', m.maddeIcerik || '']
        );
      }
    }

    return res.status(201).json(newSozlesme);
  } catch (err) {
    console.error('Satis sozlesme POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/satissozlesme/:id  - satış sözleşmesi güncelle
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    const existing = await db.query('SELECT id, olusturan_kullanici FROM satis_sozlesme WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Satış sözleşmesi bulunamadı.' });
    }
    if (!isAdmin && existing.rows[0].olusturan_kullanici !== req.user.adSoyad && existing.rows[0].olusturan_kullanici !== req.user.userKodu) {
      return res.status(403).json({ error: 'Bu kaydı güncelleme yetkiniz yok.' });
    }

    const {
      sozlesmeNo, saticiAdi, saticiTc, aliciAdi, aliciTc,
      adres, il, ilce, mevki, adaNo, parselNo, daireNo, satisTutari,
      baglanmaParasi, saticiKomisyonOrani, aliciKomisyonOrani,
      maddeler, pdfYolu, seciliMaddeler, ekMaddeler, sozlesmeTarihi, maddelerIcerik
    } = req.body;

    if (!isValidTcKimlikNo(saticiTc) || !isValidTcKimlikNo(aliciTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const fields = [];
    const values = [];
    let idx = 1;

    const addField = (col, val) => {
      if (val !== undefined) { fields.push(`${col} = $${idx++}`); values.push(val === '' ? null : val); }
    };

    addField('sozlesme_no', sozlesmeNo);
    addField('satici_adi', saticiAdi);
    addField('satici_tc', saticiTc);
    addField('alici_adi', aliciAdi);
    addField('alici_tc', aliciTc);
    addField('adres', adres);
    addField('il', il);
    addField('ilce', ilce);
    addField('mevki', mevki);
    addField('ada_no', adaNo);
    addField('parsel_no', parselNo);
    addField('daire_no', daireNo);
    addField('satis_tutari', satisTutari);
    addField('baglanma_parasi', baglanmaParasi);
    addField('satici_komisyon_orani', saticiKomisyonOrani);
    addField('alici_komisyon_orani', aliciKomisyonOrani);
    addField('maddeler', maddeler);
    addField('pdf_yolu', pdfYolu);
    addField('secili_maddeler', seciliMaddeler);
    addField('ek_maddeler', ekMaddeler);
    addField('sozlesme_tarihi', sozlesmeTarihi);

    fields.push(`upd_user = $${idx++}`); values.push(req.user.adSoyad);
    fields.push(`upd_date = $${idx++}`); values.push(new Date().toISOString());

    values.push(id);
    const result = await db.query(
      `UPDATE satis_sozlesme SET ${fields.join(', ')} WHERE id = $${idx}
       RETURNING id, satilik_id AS "satilikId", sozlesme_no AS "sozlesmeNo",
                 satici_adi AS "saticiAdi", satici_tc AS "saticiTc",
                 alici_adi AS "aliciAdi", alici_tc AS "aliciTc",
                 adres, il, ilce, mevki, ada_no AS "adaNo", parsel_no AS "parselNo",
                 daire_no AS "daireNo", satis_tutari AS "satisTutari",
                 baglanma_parasi AS "baglanmaParasi",
                 satici_komisyon_orani AS "saticiKomisyonOrani",
                 alici_komisyon_orani AS "aliciKomisyonOrani",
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
      await db.query('DELETE FROM satis_sozlesme_madde_detay WHERE sozlesme_id = $1', [id]);
      for (const m of maddelerIcerik) {
        await db.query(
          `INSERT INTO satis_sozlesme_madde_detay (sozlesme_id, madde_id, madde_sira_no, madde_baslik, madde_icerik, olusturma_tarihi)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [id, m.maddeId || null, m.siraNo || 0, m.maddeBaslik || '', m.maddeIcerik || '']
        );
      }
    }

    return res.json(updatedSozlesme);
  } catch (err) {
    console.error('Satis sozlesme PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/satissozlesme/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const check = await db.query('SELECT olusturan_kullanici FROM satis_sozlesme WHERE id = $1', [id]);
      if (check.rows.length === 0) return res.status(404).json({ error: 'Satış sözleşmesi bulunamadı.' });
      if (check.rows[0].olusturan_kullanici !== req.user.adSoyad) {
        return res.status(403).json({ error: 'Bu kaydı silme yetkiniz yok.' });
      }
    }

    await db.query('DELETE FROM satis_sozlesme_madde_detay WHERE sozlesme_id = $1', [id]);
    const result = await db.query('DELETE FROM satis_sozlesme WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Satış sözleşmesi bulunamadı.' });
    return res.json({ message: 'Satış sözleşmesi silindi.', id: result.rows[0].id });
  } catch (err) {
    console.error('Satis sozlesme DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
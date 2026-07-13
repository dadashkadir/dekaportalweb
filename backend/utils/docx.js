'use strict';

/**
 * İçeriden bold marker başlangıç/bitiş karakterleri.
 * Sadece bu modül içinde kullanılır.
 */
const BM = '\x02'; // bold marker

/**
 * Bir değeri bold+underline olarak işaretler.
 * Kullanım: maddeler içindeki sub-değişkenler için.
 */
function markBold(val) {
  const str = val == null ? '' : String(val);
  return str ? BM + str + BM : '';
}

/**
 * Türkçe sayı yazı çevirici (örn: 125000 → "YÜZYİRMİBEŞBİN")
 */
function turkceYaz(sayi) {
  if (!sayi && sayi !== 0) return '';
  sayi = Math.floor(Number(sayi));
  if (isNaN(sayi) || sayi < 0) return '';
  if (sayi === 0) return 'SIFIR';
  const birler = ['', 'BİR', 'İKİ', 'ÜÇ', 'DÖRT', 'BEŞ', 'ALTI', 'YEDİ', 'SEKİZ', 'DOKUZ'];
  const onlar = ['', 'ON', 'YİRMİ', 'OTUZ', 'KIRK', 'ELLİ', 'ALTMIŞ', 'YETMİŞ', 'SEKSEN', 'DOKSAN'];
  function ucHane(n) {
    const parts = [];
    const y = Math.floor(n / 100), o = Math.floor((n % 100) / 10), b = n % 10;
    if (y === 1) parts.push('YÜZ'); else if (y > 1) parts.push(birler[y] + 'YÜZ');
    if (o > 0) parts.push(onlar[o]);
    if (b > 0) parts.push(birler[b]);
    return parts.join('');
  }
  const parts = [];
  const milyar = Math.floor(sayi / 1000000000);
  const milyon = Math.floor((sayi % 1000000000) / 1000000);
  const bin = Math.floor((sayi % 1000000) / 1000);
  const kalan = sayi % 1000;
  if (milyar > 0) parts.push(ucHane(milyar) + 'MİLYAR');
  if (milyon > 0) parts.push(ucHane(milyon) + 'MİLYON');
  if (bin > 0) parts.push(bin === 1 ? 'BİN' : ucHane(bin) + 'BİN');
  if (kalan > 0) parts.push(ucHane(kalan));
  return parts.join('');
}

/**
 * DOCX şablonunu iki map ile doldurur:
 *
 * boldMap  – değerleri KALIN + ALTI ÇİZGİLİ olarak yazılır   (TC, isim, tarih, tutar...)
 * plainMap – değerleri NORMAL metin olarak yazılır             (MADDELER, uzun paragraflar)
 *
 * plainMap değerleri içinde markBold() ile işaretlenmiş parçalar bold+underline çıkar.
 * Şablondaki değiştirilmeyen metin (sözleşme gövdesi) orijinal formatını korur.
 */
function replaceDocx(buffer, boldMap, plainMap = {}) {
  const PizZip = require('pizzip');
  const zip = new PizZip(buffer);

  const esc = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const BOLD_RPR = '<w:rPr><w:b/><w:bCs/><w:u w:val="single"/></w:rPr>';

  // boldMap değerlerini BM marker ile sar → bold segment olacak
  const fullMap = {};
  for (const [k, v] of Object.entries(boldMap || {})) {
    const str = v == null ? '' : String(v);
    fullMap[k] = str ? BM + str + BM : '';
  }
  // plainMap değerlerini düz al (ama içinde BM marker olabilir)
  for (const [k, v] of Object.entries(plainMap || {})) {
    fullMap[k] = v == null ? '' : String(v);
  }

  if (Object.keys(fullMap).length === 0) {
    return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
  }

  // plainMap key listesi: bu key'leri içeren paragraflarda bold/underline temizlenir
  const plainKeys = Object.keys(plainMap || {});

  /**
   * rPr'den bold ve underline özelliklerini kaldırır (plainMap paragrafları için).
   */
  function stripBoldUnderline(rPr) {
    if (!rPr) return '';
    return rPr
      .replace(/<w:b\s*\/>/g, '')
      .replace(/<w:bCs\s*\/>/g, '')
      .replace(/<w:u\s[^>]*\/>/g, '');
  }

  /**
   * Metni BM marker'larına göre segmentlere ayırır.
   * Dönen dizi: [{ text, bold }]
   */
  function segmentize(text) {
    if (!text.includes(BM)) {
      return text ? [{ text, bold: false }] : [];
    }
    const parts = text.split(BM);
    const result = [];
    parts.forEach((part, i) => {
      if (part) result.push({ text: part, bold: i % 2 === 1 });
    });
    return result;
  }

  /**
   * Segmentleri Word XML run'larına dönüştürür.
   * Normal segmentler baseRPr ile, bold segmentler BOLD_RPR ile yazılır.
   */
  function buildRuns(segments, baseRPr) {
    let runs = '';
    for (const seg of segments) {
      const rpr = seg.bold ? BOLD_RPR : baseRPr;
      const lines = seg.text.split('\n');
      lines.forEach((line, li) => {
        if (li > 0) {
          // Yumuşak satır sonu
          runs += `<w:r>${rpr}<w:br w:type="textWrapping"/></w:r>`;
        }
        if (line !== '') {
          const sp = (line.startsWith(' ') || line.endsWith(' '))
            ? ' xml:space="preserve"' : '';
          runs += `<w:r>${rpr}<w:t${sp}>${esc(line)}</w:t></w:r>`;
        }
      });
    }
    return runs;
  }

  Object.keys(zip.files)
    .filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n))
    .forEach((fn) => {
      const f = zip.files[fn];
      if (!f || f.dir) return;
      let xml = f.asText();

      xml = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (para) => {
        // Paragraftaki tüm <w:t> içeriklerini birleştir
        let combined = '';
        para.replace(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g, (_, t) => {
          combined += t;
        });

        // Placeholder var mı? ({KEY} veya [KEY] formatı)
        let hasPlaceholder = false;
        for (const k of Object.keys(fullMap)) {
          if (combined.includes('{' + k + '}') || combined.includes('[' + k + ']')) {
            hasPlaceholder = true; break;
          }
        }
        if (!hasPlaceholder) return para;

        // Placeholder'ları BM-marker'lı değerlerle değiştir ({KEY} ve [KEY] her ikisi)
        let processed = combined;
        for (const [k, v] of Object.entries(fullMap)) {
          processed = processed.split('{' + k + '}').join(v);
          processed = processed.split('[' + k + ']').join(v);
        }

        // BM marker'larına göre segmentlere ayır
        const segments = segmentize(processed);
        if (!segments.length) return para;

        // Paragraftaki ilk run'ın rPr'sini al (normal metin için base format)
        // plainMap key içeriyorsa (örn: MADDELER) bold/underline temizlenir
        const rPrMatch = para.match(/<w:rPr>[\s\S]*?<\/w:rPr>/);
        const rawRPr = rPrMatch ? rPrMatch[0] : '';
        const isPlainPara = plainKeys.some(
          (pk) => combined.includes('{' + pk + '}') || combined.includes('[' + pk + ']')
        );
        const baseRPr = isPlainPara ? stripBoldUnderline(rawRPr) : rawRPr;

        const newRuns = buildRuns(segments, baseRPr);

        // Paragraftaki tüm run'ları değiştir: ilk → newRuns, geri kalanlar → boş
        let first = true;
        return para.replace(/<w:r[ >][\s\S]*?<\/w:r>/g, (run) => {
          if (!first) return '';
          first = false;
          return newRuns;
        });
      });

      zip.file(fn, xml);
    });

  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/**
 * Belirtilen dizine gerekirse mkdir yapar ve buffer'ı dosyaya yazar.
 */
function saveDocx(filePath, buffer) {
  const fs = require('fs');
  const path = require('path');
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, buffer);
}

/**
 * Dosya adı için güvenli string oluşturur (Türkçe karakter, boşluk temizler).
 */
function safeName(str) {
  if (!str) return '';
  return str
    .replace(/ğ/g, 'g').replace(/Ğ/g, 'G')
    .replace(/ü/g, 'u').replace(/Ü/g, 'U')
    .replace(/ş/g, 's').replace(/Ş/g, 'S')
    .replace(/ı/g, 'i').replace(/İ/g, 'I')
    .replace(/ö/g, 'o').replace(/Ö/g, 'O')
    .replace(/ç/g, 'c').replace(/Ç/g, 'C')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .substring(0, 40);
}

module.exports = { turkceYaz, replaceDocx, saveDocx, markBold, safeName };

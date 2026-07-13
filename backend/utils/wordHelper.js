/**
 * C# WordReplacer mantığının Node.js karşılığı.
 * Word XML'deki {PLACEHOLDER} değerlerini verideki değerlerle değiştirir.
 * Paragraph içindeki run'lar birleştirilerek placeholder'lar bölünmüş olsa bile doğru çalışır.
 */
let PizZip;
try { PizZip = require('pizzip'); } catch (e) { throw new Error('pizzip paketi bulunamadı: npm install pizzip'); }

/**
 * @param {Buffer|string} buffer - Docx dosyası binary içeriği
 * @param {Object} map - { PLACEHOLDER: 'değer' } sözlüğü
 * @returns {Buffer} - İşlenmiş docx dosyası
 */
function replaceDocx(buffer, map) {
  const zip = new PizZip(buffer);

  // Belge, header ve footer XML dosyalarını işle
  const xmlFiles = Object.keys(zip.files).filter(name =>
    /^word\/(document|header\d*|footer\d*)\.xml$/.test(name)
  );

  for (const fileName of xmlFiles) {
    const file = zip.files[fileName];
    if (!file || file.dir) continue;
    const xml = file.asText();
    zip.file(fileName, processXml(xml, map));
  }

  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function processXml(xml, map) {
  // Her paragrafı ayrı ayrı işle
  return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, para => replaceParagraph(para, map));
}

function replaceParagraph(para, map) {
  // Paragraph içindeki tüm run'ların text'lerini topla
  const runRegex = /<w:r[ >][\s\S]*?<\/w:r>/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = runRegex.exec(para)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'literal', value: para.slice(lastIndex, match.index) });
    }
    // <w:t> etiketini doğru yakala: <w:tabs>, <w:tbl> gibi etiketlerle karışmasın
    const tMatch = match[0].match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/);
    parts.push({ type: 'run', xml: match[0], text: tMatch ? tMatch[1] : '' });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < para.length) {
    parts.push({ type: 'literal', value: para.slice(lastIndex) });
  }

  // Tüm run text'lerini birleştir
  const combined = parts.filter(p => p.type === 'run').map(p => p.text).join('');

  // Placeholder değişimlerini yap
  let replaced = combined;
  for (const [key, val] of Object.entries(map)) {
    replaced = replaced.split(`{${key}}`).join(val !== null && val !== undefined ? String(val) : '');
  }

  if (replaced === combined) return para; // Değişiklik yok

  // Yeniden yaz: ilk run'a tüm metni koy, diğerlerini temizle
  let firstRunDone = false;
  let result = '';

  for (const part of parts) {
    if (part.type === 'literal') {
      result += part.value;
    } else {
      if (!firstRunDone) {
        firstRunDone = true;
        result += buildRunWithText(part.xml, replaced);
      } else {
        // Diğer run'ların text'ini temizle (format özelliklerini koru)
        result += part.xml.replace(/<w:t[^>]*>[\s\S]*?<\/w:t>/g, '');
      }
    }
  }

  return result;
}

function buildRunWithText(runXml, text) {
  const lines = text.split('\n');

  if (lines.length === 1) {
    return runXml.replace(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/, buildWt(text));
  }

  // Çok satırlı metin: satır aralarına w:br ekle
  const propsMatch = runXml.match(/(<w:rPr>[\s\S]*?<\/w:rPr>)/);
  const rPr = propsMatch ? propsMatch[1] : '';

  let result = '';
  lines.forEach((line, i) => {
    if (i === 0) {
      result += runXml.replace(/<w:t[^>]*>[\s\S]*?<\/w:t>/, buildWt(line));
    } else {
      result += `<w:r>${rPr}<w:br/></w:r><w:r>${rPr}${buildWt(line)}</w:r>`;
    }
  });
  return result;
}

function buildWt(text) {
  const spaceAttr = (text.startsWith(' ') || text.endsWith(' ')) ? ' xml:space="preserve"' : '';
  return `<w:t${spaceAttr}>${escXml(text)}</w:t>`;
}

function escXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = { replaceDocx };

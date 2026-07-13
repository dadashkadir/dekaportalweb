// T.C. Kimlik No doğrulaması (resmi algoritma).
// Boş/undefined değerler geçerli sayılır (TC alanı formda zorunlu değil);
// sadece bir değer girildiyse formatı ve checksum'ı doğrular.
function isValidTcKimlikNo(tc) {
  if (tc === undefined || tc === null || tc === '') return true;
  const str = String(tc).trim();
  if (!/^[0-9]{11}$/.test(str)) return false;
  if (str[0] === '0') return false;

  const digits = str.split('').map(Number);
  const sumOdd = digits[0] + digits[2] + digits[4] + digits[6] + digits[8];
  const sumEven = digits[1] + digits[3] + digits[5] + digits[7];
  const digit10 = ((sumOdd * 7) - sumEven) % 10;
  if (digit10 < 0 || digit10 !== digits[9]) return false;

  const sumFirst10 = digits.slice(0, 10).reduce((a, b) => a + b, 0);
  const digit11 = sumFirst10 % 10;
  if (digit11 !== digits[10]) return false;

  return true;
}

module.exports = { isValidTcKimlikNo };
import QRCode from 'qrcode';

/** PNG of the Código the till types or scans. The hyphenated form is only for reading. */
export function voucherQrPng(code: string): Promise<Buffer> {
  return QRCode.toBuffer(code, {
    type: 'png',
    width: 640,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

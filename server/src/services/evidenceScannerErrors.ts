export class EvidenceScannerUnavailableError extends Error {
  status = 503;
  constructor(message = 'Evidence malware scanner is unavailable. Please try again later.') {
    super(message);
    this.name = 'EvidenceScannerUnavailableError';
  }
}

export class EvidenceMalwareDetectedError extends Error {
  status = 422;
  constructor() {
    super('The uploaded file was rejected by malware scanning.');
    this.name = 'EvidenceMalwareDetectedError';
  }
}

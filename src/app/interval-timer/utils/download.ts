import { ExportFile } from './library-transfer';

/** Offers a JSON file for download. */
export function downloadFile({ name, content }: ExportFile): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers start the download late; revoking the URL before that would cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

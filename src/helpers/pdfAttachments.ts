export interface PdfAttachment {
  name: string;
  mimeType: string;
  data: Uint8Array;
}

// Return a new PDF; the selected source is never modified.
export async function addPdfAttachments(pdfBytes: ArrayBuffer, attachments: PdfAttachment[]): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFDict } = await import('pdf-lib');
  const pdf = await PDFDocument.load(pdfBytes);
  const names = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (names?.has(PDFName.of('EmbeddedFiles'))) {
    throw new Error('This PDF already contains embedded files. Choose the original printout instead.');
  }
  const usedNames = new Set<string>();
  for (const attachment of attachments) {
    const filename = attachment.name || 'attachment';
    const dot = filename.lastIndexOf('.');
    const base = dot > 0 ? filename.slice(0, dot) : filename;
    const extension = dot > 0 ? filename.slice(dot) : '';
    let unique = filename;
    let suffix = 2;
    while (usedNames.has(unique)) unique = `${base} (${suffix++})${extension}`;
    usedNames.add(unique);
    await pdf.attach(attachment.data, unique, { mimeType: attachment.mimeType || 'application/octet-stream' });
  }
  return pdf.save();
}
